"""Who is in front of the camera, smoothed over time.

The recognizer answers "who is this face?" for every single frame, and a single
frame is noisy: the same person scores 0.46-0.74, and a head turned towards the
screen scores 0.05-0.15 ("Unknown"). Deciding on single frames makes the garage
flicker, so this tracker turns the per-frame results into a stable state:

    none      nobody in view
    looking   a face is in view but not usable (turned away / blurred / too small)
    allowed   an allowed person is present      (opens the garage)
    denied    a known, not-allowed person       (never opens)
    unknown   somebody we do not know           (never opens)

Rules
  * Only *usable* faces vote. An unusable frame neither confirms nor cancels.
  * ``allowed`` needs ``confirm_hits`` usable matches in the last ``window_s``,
    at least ``min_ratio`` of all usable frames in that window, and a mean
    similarity of ``open_similarity`` (a bit above the per-frame threshold).
  * Once ``allowed`` it is held until ``leave_grace_s`` passes without a new
    usable allowed match, so looking away for a moment does not cancel it.
  * No frames at all (camera down) count as nobody: call ``update([], now)``.

Pure logic, no I/O and no clock of its own: ``now`` is passed in, so the tests
can replay a log.
"""

from __future__ import annotations

import threading
from collections import deque
from dataclasses import dataclass

from .config import PresenceConfig
from .recognizer import FaceResult

NONE, LOOKING, ALLOWED, DENIED, UNKNOWN = "none", "looking", "allowed", "denied", "unknown"


@dataclass
class PresenceState:
    state: str = NONE
    name: str | None = None
    similarity: float = 0.0          # smoothed
    since: float = 0.0               # when the state last changed
    last_allowed_at: float = 0.0     # last usable allowed match (0 = never)
    hits: int = 0                    # usable matches that back the state, within the window

    def to_dict(self, now: float | None = None) -> dict:
        return {
            "state": self.state,
            "name": self.name,
            "similarity": round(float(self.similarity), 3),
            "since": self.since,
            "age_s": round(now - self.since, 1) if now is not None and self.since else None,
            "last_allowed_at": self.last_allowed_at,
            "hits": self.hits,
        }


@dataclass
class _Vote:
    t: float
    kind: str            # allowed | denied | unknown
    name: str | None
    similarity: float


def _vote_for(faces: list[FaceResult]) -> _Vote | None:
    """The single most relevant usable face of a frame, or None."""

    usable = [face for face in faces if face.usable]
    if not usable:
        return None
    allowed = [f for f in usable if f.known and f.allowed and f.name]
    if allowed:
        best = max(allowed, key=lambda f: f.similarity)
        return _Vote(0.0, ALLOWED, best.name, best.similarity)
    denied = [f for f in usable if f.known and f.name]
    if denied:
        best = max(denied, key=lambda f: f.similarity)
        return _Vote(0.0, DENIED, best.name, best.similarity)
    best = max(usable, key=lambda f: f.similarity)
    return _Vote(0.0, UNKNOWN, None, best.similarity)


class PresenceTracker:
    def __init__(self, cfg: PresenceConfig):
        self.cfg = cfg
        self._lock = threading.Lock()
        self._votes: deque[_Vote] = deque()
        self._state = PresenceState()
        self._last_face_t = 0.0       # last frame with any face (usable or not)
        self._last_update = 0.0

    # ------------------------------------------------------------------ update
    def update(self, faces: list[FaceResult], now: float) -> PresenceState:
        with self._lock:
            self._last_update = now
            if faces:
                self._last_face_t = now
            vote = _vote_for(faces)
            if vote is not None:
                vote.t = now
                self._votes.append(vote)
                if vote.kind == ALLOWED:
                    self._state.last_allowed_at = now
            while self._votes and now - self._votes[0].t > self.cfg.window_s:
                self._votes.popleft()
            self._decide(now)
            return self._copy()

    def snapshot(self, now: float) -> PresenceState:
        """Current state; if nothing has been fed for a while (loop stalled) it decays like 'no frames'."""

        with self._lock:
            if now - self._last_update > self.cfg.window_s + 1.0:
                self._last_update = now
                while self._votes and now - self._votes[0].t > self.cfg.window_s:
                    self._votes.popleft()
                self._decide(now)
            return self._copy()

    # ----------------------------------------------------------------- helpers
    def _copy(self) -> PresenceState:
        s = self._state
        return PresenceState(s.state, s.name, s.similarity, s.since, s.last_allowed_at, s.hits)

    def _set(self, now: float, state: str, name: str | None, similarity: float, hits: int) -> None:
        s = self._state
        if s.state != state:
            s.since = now
        s.state, s.name, s.similarity, s.hits = state, name, similarity, hits

    def _smoothed(self, votes: list[_Vote]) -> float:
        recent = votes[-self.cfg.smooth_n:]
        return sum(v.similarity for v in recent) / len(recent) if recent else 0.0

    def _decide(self, now: float) -> None:
        cfg = self.cfg
        votes = list(self._votes)
        allowed = [v for v in votes if v.kind == ALLOWED]
        denied = [v for v in votes if v.kind == DENIED]
        unknown = [v for v in votes if v.kind == UNKNOWN]
        total = len(votes)

        # 1. an allowed person who is already present is held through the grace period
        if self._state.state == ALLOWED:
            if now - self._state.last_allowed_at <= cfg.leave_grace_s:
                if allowed:
                    self._set(now, ALLOWED, allowed[-1].name, self._smoothed(allowed), len(allowed))
                return
            # grace over -> fall through and re-evaluate from scratch

        # 2. a new allowed person
        if (
            len(allowed) >= cfg.confirm_hits
            and now - allowed[-1].t <= cfg.leave_grace_s       # the evidence must be fresh
            and len(allowed) / total >= cfg.min_ratio
            and self._smoothed(allowed) >= cfg.open_similarity
        ):
            best_name = max({v.name for v in allowed}, key=lambda n: sum(1 for v in allowed if v.name == n))
            self._set(now, ALLOWED, best_name, self._smoothed(allowed), len(allowed))
            return

        # 3. someone known but not allowed, or a stranger (never opens anything)
        if len(denied) >= cfg.confirm_hits and len(denied) >= len(allowed):
            self._set(now, DENIED, denied[-1].name, self._smoothed(denied), len(denied))
            return
        if len(unknown) >= cfg.confirm_hits and len(unknown) > len(allowed):
            self._set(now, UNKNOWN, None, self._smoothed(unknown), len(unknown))
            return

        # 4. something is in view but we cannot tell yet, or nobody
        if now - self._last_face_t <= cfg.window_s:
            self._set(now, LOOKING, None, 0.0, 0)
        else:
            self._set(now, NONE, None, 0.0, 0)
