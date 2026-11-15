"""Offline checks for the presence tracker and the quality gate (no camera, no MQTT, no models).

    test_presence.bat            (or: python -m facecam.test_presence)

Includes a replay of real `run.bat` output (the flicker that stopped the garage opening).
"""

from __future__ import annotations

import re

import numpy as np

from .config import PresenceConfig, RecognitionConfig
from .presence import ALLOWED, DENIED, LOOKING, NONE, UNKNOWN, PresenceTracker
from .recognizer import FaceResult, assess_quality, yaw_proxy

BASE = 1_000_000.0


def face(kind: str, sim: float = 0.6, usable: bool = True) -> FaceResult:
    if kind == "allowed":
        return FaceResult(bbox=(0, 0, 120, 120), det_score=0.9, name="Alice", similarity=sim, known=True, allowed=True, usable=usable)
    if kind == "denied":
        return FaceResult(bbox=(0, 0, 120, 120), det_score=0.9, name="Mallory", similarity=sim, known=True, allowed=False, usable=usable)
    return FaceResult(bbox=(0, 0, 120, 120), det_score=0.9, name=None, similarity=sim, known=False, allowed=False, usable=usable)


def run(tracker: PresenceTracker, frames, start: float = BASE, step: float = 0.15):
    """frames: list of [FaceResult] (or None for no face). Returns the state after each frame."""

    states = []
    t = start
    for item in frames:
        states.append(tracker.update(item or [], t))
        t += step
    return states


def first_index(states, name: str) -> int | None:
    for index, state in enumerate(states):
        if state.state == name:
            return index
    return None


def tracker(**overrides) -> PresenceTracker:
    cfg = PresenceConfig()
    for key, value in overrides.items():
        setattr(cfg, key, value)
    return PresenceTracker(cfg)


# --------------------------------------------------------------------------- tracker
def test_confirms_after_a_few_good_frames():
    states = run(tracker(), [[face("allowed", 0.6)]] * 6)
    assert states[0].state == LOOKING or states[0].state == NONE or states[0].state != ALLOWED
    index = first_index(states, ALLOWED)
    assert index is not None and index <= 3, f"confirmed at frame {index}"
    assert states[-1].name == "Alice"


def test_a_lone_hit_never_opens():
    states = run(tracker(), [[face("allowed", 0.9)]] + [None] * 30)
    assert first_index(states, ALLOWED) is None


def test_low_similarity_never_opens():
    # per-frame matches (>= 0.45) but the mean stays under open_similarity (0.50)
    states = run(tracker(), [[face("allowed", 0.46)]] * 20)
    assert first_index(states, ALLOWED) is None


def test_interleaved_unusable_frames_do_not_block_it():
    frames = []
    for _ in range(8):
        frames += [[face("allowed", 0.6)], [face("unknown", 0.1, usable=False)]]
    states = run(tracker(), frames)
    assert first_index(states, ALLOWED) is not None
    assert states[-1].state == ALLOWED


def test_flicker_with_usable_strangers_does_not_confirm():
    # mostly "unknown" usable frames: the allowed share is below min_ratio
    frames = []
    for _ in range(10):
        frames += [[face("unknown", 0.3)], [face("unknown", 0.3)], [face("allowed", 0.6)]]
    states = run(tracker(), frames)
    assert first_index(states, ALLOWED) is None, "a stranger who sometimes scores above the threshold must not open it"


def test_held_while_looking_away_then_leaves_after_grace():
    p = tracker(leave_grace_s=2.0)
    states = run(p, [[face("allowed", 0.65)]] * 6)
    assert states[-1].state == ALLOWED
    # looking at the screen for 1.5 s: unusable frames only
    away = run(p, [[face("unknown", 0.05, usable=False)]] * 10, start=BASE + 1.0)      # 1.5 s
    assert all(s.state == ALLOWED for s in away), "must stay present through a short look-away"
    gone = run(p, [[face("unknown", 0.05, usable=False)]] * 30, start=BASE + 2.5)      # up to 7 s
    assert gone[-1].state in (LOOKING, NONE)
    assert gone[-1].state != ALLOWED


def test_nobody_after_no_frames():
    p = tracker()
    run(p, [[face("allowed", 0.65)]] * 6)
    states = run(p, [None] * 40, start=BASE + 1.0)
    assert states[-1].state == NONE


def test_denied_and_unknown_never_become_allowed():
    states = run(tracker(), [[face("denied", 0.8)]] * 10)
    assert states[-1].state == DENIED and first_index(states, ALLOWED) is None
    states = run(tracker(), [[face("unknown", 0.3)]] * 10)
    assert states[-1].state == UNKNOWN and first_index(states, ALLOWED) is None


def test_unusable_only_is_looking():
    states = run(tracker(), [[face("allowed", 0.9, usable=False)]] * 10)
    assert states[-1].state == LOOKING and first_index(states, ALLOWED) is None


def test_snapshot_decays_when_the_loop_stalls():
    p = tracker()
    run(p, [[face("allowed", 0.65)]] * 6)
    assert p.snapshot(BASE + 1.0).state == ALLOWED
    assert p.snapshot(BASE + 60.0).state == NONE


# ------------------------------------------------------------------------ quality gate
def kps(eye_dist: float = 40.0, nose_offset: float = 0.0):
    # left eye, right eye, nose, mouth l, mouth r
    return np.array([[100, 100], [100 + eye_dist, 100], [100 + eye_dist / 2 + nose_offset, 130], [105, 160], [135, 160]], dtype=np.float32)


def sharp_frame() -> np.ndarray:
    rng = np.random.default_rng(1)
    return rng.integers(0, 255, (300, 300, 3), dtype=np.uint8)       # lots of edges


def flat_frame() -> np.ndarray:
    return np.full((300, 300, 3), 128, dtype=np.uint8)               # no detail = blurry


def test_yaw_proxy():
    assert yaw_proxy(kps(40, 0)) < 0.05
    assert yaw_proxy(kps(40, 20)) > 0.45               # nose far off-centre = turned away
    assert yaw_proxy(kps(0.5, 0)) == 1.0               # eyes on top of each other = profile
    assert yaw_proxy(None) == 0.0


def test_quality_gate():
    cfg = RecognitionConfig()
    box = (80, 60, 200, 190)                           # 120 x 130 px
    good = assess_quality(cfg, det_score=0.9, bbox=box, kps=kps(40, 2), frame=sharp_frame())
    assert good.usable, good
    turned = assess_quality(cfg, det_score=0.9, bbox=box, kps=kps(40, 24), frame=sharp_frame())
    assert not turned.usable and turned.reason == "turned"
    blurry = assess_quality(cfg, det_score=0.9, bbox=box, kps=kps(40, 2), frame=flat_frame())
    assert not blurry.usable and blurry.reason == "blurry"
    small = assess_quality(cfg, det_score=0.9, bbox=(80, 60, 130, 110), kps=kps(40, 2), frame=sharp_frame())
    assert not small.usable and small.reason == "small"


# --------------------------------------------------------------------- replay of a real log
# Taken from a real run.bat session (same face, phone camera). Lines are "[HH:MM:SS] label sim".
# A face turned away scores "Unknown 0.05-0.45": the replay treats every "Unknown" as a frame
# the quality gate would have marked unusable (the person was looking at the screen), which is
# what the gate is for. Allowed frames are usable.
REAL_LOG = """
[19:00:03] Unknown 0.12
[19:00:04] Unknown 0.07
[19:00:04] Unknown 0.15
[19:00:04] Unknown 0.11
[19:00:04] Unknown 0.17
[19:00:04] Unknown 0.19
[19:00:05] Unknown 0.22
[19:00:05] Unknown 0.09
[19:00:05] Unknown 0.15
[19:00:05] Unknown 0.13
[19:00:05] Unknown 0.10
[19:00:06] Unknown 0.08
[19:00:06] Unknown 0.10
[19:00:06] Unknown 0.39
[19:00:07] Redouane 0.46 ALLOW
[19:00:07] Unknown 0.28
[19:00:07] Redouane 0.49 ALLOW
[19:00:07] Redouane 0.46 ALLOW
[19:00:07] Redouane 0.60 ALLOW
[19:00:07] Redouane 0.62 ALLOW
[19:00:07] Redouane 0.66 ALLOW
[19:00:07] Redouane 0.69 ALLOW
[19:00:07] Redouane 0.68 ALLOW
[19:00:08] Redouane 0.66 ALLOW
[19:00:08] Redouane 0.65 ALLOW
[19:00:08] Redouane 0.67 ALLOW
[19:00:08] Redouane 0.61 ALLOW
[19:00:08] Redouane 0.58 ALLOW
[19:00:08] Unknown 0.12
[19:00:08] Unknown 0.08
[19:00:08] Unknown 0.33
[19:00:08] Unknown 0.15
[19:00:08] Unknown 0.07
[19:00:09] Unknown 0.04
[19:00:09] Redouane 0.46 ALLOW
[19:00:09] Unknown 0.27
[19:00:09] Unknown 0.10
[19:00:09] Unknown 0.07
[19:00:09] Unknown 0.10
[19:00:09] Unknown 0.09
[19:00:10] Unknown 0.13
[19:00:10] Unknown 0.07
[19:00:10] Unknown 0.19
[19:00:10] Unknown 0.28
[19:00:11] Unknown 0.18
[19:00:11] Unknown 0.45
[19:00:11] Unknown 0.38
[19:00:11] Redouane 0.51 ALLOW
"""


def parse_log(text: str):
    """-> list of (time, FaceResult). Lines in the same second are spread evenly over it."""

    rows = []
    for line in text.strip().splitlines():
        match = re.match(r"\[(\d\d):(\d\d):(\d\d)\]\s+(\w+)\s+([\d.]+)", line.strip())
        if not match:
            continue
        h, m, s, label, sim = match.groups()
        rows.append((int(h) * 3600 + int(m) * 60 + int(s), label, float(sim)))
    out = []
    for second in sorted({r[0] for r in rows}):
        group = [r for r in rows if r[0] == second]
        for index, (_, label, sim) in enumerate(group):
            t = BASE + (second - rows[0][0]) + index / len(group)
            if label == "Unknown":
                out.append((t, face("unknown", sim, usable=False)))
            else:
                out.append((t, face("allowed", sim)))
    return out


def test_replay_real_log():
    p = tracker()
    states = []
    for t, result in parse_log(REAL_LOG):
        states.append((t, p.update([result], t)))
    # While the person looks at the screen (19:00:03 - 19:00:06) nothing may be confirmed ...
    early = [s for t, s in states if t < BASE + 3.9]
    assert all(s.state != ALLOWED for s in early)
    # ... and it must confirm in the first second of good frames (the old gate needed 3 CONSECUTIVE ones).
    confirmed = next((t for t, s in states if s.state == ALLOWED), None)
    assert confirmed is not None and confirmed - BASE < 5.5, f"confirmed at +{(confirmed or 0) - BASE:.2f}s"
    # Then it holds through the short look-aways (unusable runs of ~1-2 s) that followed ...
    # (the last allowed frame before the long gap is at +6.1 s; the 2 s grace ends at +8.1 s)
    held = [s for t, s in states if BASE + 4.5 <= t <= BASE + 8.1]
    assert held and all(s.state == ALLOWED for s in held), [s.state for s in held]
    # ... but a gap longer than the grace (2.7 s here, before the last allowed frame) does let go.
    assert any(s.state != ALLOWED for t, s in states if BASE + 8.2 <= t <= BASE + 8.7)


def main() -> int:
    tests = [(name, fn) for name, fn in sorted(globals().items()) if name.startswith("test_") and callable(fn)]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f"ok    {name}")
        except AssertionError as exc:
            failed += 1
            print(f"FAIL  {name}: {exc}")
    print(f"\n{len(tests) - failed}/{len(tests)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
