"""Enrolled face gallery: embeddings + allow / deny flag.

Biometric data stays local in ``data/gallery.json`` and is git-ignored.
"""

from __future__ import annotations

import json
import os
import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

import numpy as np

GALLERY_VERSION = 1


def _normalize(embedding: Iterable[float]) -> np.ndarray:
    vector = np.asarray(list(embedding), dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(vector))
    if norm > 0:
        vector = vector / norm
    return vector


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class GalleryEntry:
    name: str
    allow: bool
    embeddings: list[np.ndarray] = field(default_factory=list)
    created: str = ""
    updated: str = ""

    @property
    def samples(self) -> int:
        return len(self.embeddings)


@dataclass
class Match:
    entry: GalleryEntry
    similarity: float
    embedding_index: int


class Gallery:
    """Thread-safe, file-backed list of people."""

    def __init__(self, path: str | Path, model: str = ""):
        self.path = Path(path)
        self.model = model
        self.stored_model = ""
        self.warning = ""
        self._entries: list[GalleryEntry] = []
        self._mtime = 0.0
        self._lock = threading.RLock()
        self.load()

    # ------------------------------------------------------------------ load
    def load(self) -> None:
        with self._lock:
            self._entries = []
            self.stored_model = ""
            self.warning = ""
            if not self.path.is_file():
                self._mtime = 0.0
                return

            try:
                raw = json.loads(self.path.read_text(encoding="utf-8-sig"))
            except (OSError, json.JSONDecodeError) as exc:
                self.warning = f"Cannot read gallery {self.path}: {exc}"
                self._mtime = 0.0
                return

            self.stored_model = str(raw.get("model") or "")
            if self.stored_model and self.model and self.stored_model != self.model:
                self.warning = (
                    f"Gallery was enrolled with model {self.stored_model!r}, "
                    f"but the service uses {self.model!r}. Re-enroll the faces."
                )

            for item in raw.get("faces", []):
                if not isinstance(item, dict):
                    continue
                name = str(item.get("name") or "").strip()
                if not name:
                    continue
                embeddings: list[np.ndarray] = []
                for value in item.get("embeddings", []):
                    try:
                        vector = _normalize(value)
                    except (TypeError, ValueError):
                        continue
                    if vector.size:
                        embeddings.append(vector)
                if not embeddings:
                    continue
                self._entries.append(
                    GalleryEntry(
                        name=name,
                        allow=bool(item.get("allow", False)),
                        embeddings=embeddings,
                        created=str(item.get("created") or ""),
                        updated=str(item.get("updated") or ""),
                    )
                )

            try:
                self._mtime = self.path.stat().st_mtime
            except OSError:
                self._mtime = 0.0

    def reload_if_changed(self) -> bool:
        """Reload when another process (the enrollment CLI) wrote the file."""

        try:
            mtime = self.path.stat().st_mtime
        except OSError:
            mtime = 0.0
        if mtime == self._mtime:
            return False
        self.load()
        return True

    # ------------------------------------------------------------------ save
    def save(self) -> None:
        with self._lock:
            data = {
                "version": GALLERY_VERSION,
                "model": self.model or self.stored_model,
                "faces": [
                    {
                        "name": entry.name,
                        "allow": bool(entry.allow),
                        "created": entry.created,
                        "updated": entry.updated,
                        "embeddings": [
                            [round(float(value), 6) for value in vector]
                            for vector in entry.embeddings
                        ],
                    }
                    for entry in self._entries
                ],
            }
            self.path.parent.mkdir(parents=True, exist_ok=True)
            temporary = self.path.with_suffix(self.path.suffix + ".tmp")
            temporary.write_text(
                json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            os.replace(temporary, self.path)
            try:
                self._mtime = self.path.stat().st_mtime
            except OSError:
                self._mtime = 0.0

    # --------------------------------------------------------------- editing
    def get(self, name: str) -> GalleryEntry | None:
        wanted = name.strip().casefold()
        with self._lock:
            for entry in self._entries:
                if entry.name.casefold() == wanted:
                    return entry
        return None

    def add(
        self,
        name: str,
        embeddings: Iterable[Iterable[float]],
        allow: bool = True,
        replace: bool = True,
    ) -> GalleryEntry:
        name = name.strip()
        if not name:
            raise ValueError("A name is required")
        vectors = [_normalize(vector) for vector in embeddings]
        vectors = [vector for vector in vectors if vector.size]
        if not vectors:
            raise ValueError("At least one face embedding is required")

        now = _iso_now()
        with self._lock:
            entry = self.get(name)
            if entry is None:
                entry = GalleryEntry(
                    name=name,
                    allow=allow,
                    embeddings=vectors,
                    created=now,
                    updated=now,
                )
                self._entries.append(entry)
            else:
                if replace:
                    entry.embeddings = vectors
                else:
                    entry.embeddings.extend(vectors)
                entry.allow = allow
                entry.updated = now
            self.save()
            return entry

    def remove(self, name: str) -> bool:
        wanted = name.strip().casefold()
        with self._lock:
            before = len(self._entries)
            self._entries = [e for e in self._entries if e.name.casefold() != wanted]
            if len(self._entries) == before:
                return False
            self.save()
            return True

    def set_allow(self, name: str, allow: bool) -> bool:
        with self._lock:
            entry = self.get(name)
            if entry is None:
                return False
            entry.allow = allow
            entry.updated = _iso_now()
            self.save()
            return True

    # -------------------------------------------------------------- matching
    def match(self, embedding: Iterable[float]) -> Match | None:
        vector = _normalize(embedding)
        best: Match | None = None
        with self._lock:
            for entry in self._entries:
                for index, enrolled in enumerate(entry.embeddings):
                    if enrolled.shape != vector.shape:
                        continue
                    similarity = float(np.dot(vector, enrolled))
                    if best is None or similarity > best.similarity:
                        best = Match(entry=entry, similarity=similarity, embedding_index=index)
        return best

    # ----------------------------------------------------------------- views
    def entries(self) -> list[GalleryEntry]:
        with self._lock:
            return list(self._entries)

    def public(self) -> dict:
        with self._lock:
            return {
                "count": len(self._entries),
                "model": self.model or self.stored_model,
                "names": [
                    {
                        "name": entry.name,
                        "allow": bool(entry.allow),
                        "samples": entry.samples,
                        "updated": entry.updated,
                    }
                    for entry in self._entries
                ],
            }

    def summary(self) -> str:
        with self._lock:
            if not self._entries:
                return "no faces enrolled"
            return ", ".join(
                f"{entry.name}{' (allow)' if entry.allow else ' (deny)'}"
                for entry in self._entries
            )
