# """Enrolled face gallery: embeddings + allow / deny flag.

# Biometric data stays local in ``data/gallery.json`` and is git-ignored.
# """

# from __future__ import annotations

# import json
# import os
# import threading
# from dataclasses import dataclass, field
# from datetime import datetime, timezone
# from pathlib import Path
# from typing import Iterable

# import numpy as np

# GALLERY_VERSION = 1


# def _normalize(embedding: Iterable[float]) -> np.ndarray:
#     vector = np.asarray(list(embedding), dtype=np.float32).reshape(-1)
#     norm = float(np.linalg.norm(vector))
#     if norm > 0:
#         vector = vector / norm
#     return vector


# def _iso_now() -> str:
#     return datetime.now(timezone.utc).isoformat(timespec="seconds")


# @dataclass
# class GalleryEntry:
#     name: str
#     allow: bool
#     embeddings: list[np.ndarray] = field(default_factory=list)
#     created: str = ""
#     updated: str = ""

#     @property
#     def samples(self) -> int:
#         return len(self.embeddings)


# @dataclass
# class Match:
#     entry: GalleryEntry
#     similarity: float
#     embedding_index: int


# class Gallery:
#     """Thread-safe, file-backed list of people."""

#     def __init__(self, path: str | Path, model: str = ""):
#         self.path = Path(path)
#         self.model = model
#         self.stored_model = ""
#         self.warning = ""
#         self._entries: list[GalleryEntry] = []
#         self._mtime = 0.0
#         self._lock = threading.RLock()
#         self.load()

#     # ------------------------------------------------------------------ load
#     def load(self) -> None:
#         with self._lock:
#             self._entries = []
#             self.stored_model = ""
#             self.warning = ""
#             if not self.path.is_file():
#                 self._mtime = 0.0
#                 return

#             try:
#                 raw = json.loads(self.path.read_text(encoding="utf-8-sig"))
#             except (OSError, json.JSONDecodeError) as exc:
#                 self.warning = f"Cannot read gallery {self.path}: {exc}"
#                 self._mtime = 0.0
#                 return

#             self.stored_model = str(raw.get("model") or "")
#             if self.stored_model and self.model and self.stored_model != self.model:
#                 self.warning = (
#                     f"Gallery was enrolled with model {self.stored_model!r}, "
#                     f"but the service uses {self.model!r}. Re-enroll the faces."
#                 )

#             for item in raw.get("faces", []):
#                 if not isinstance(item, dict):
#                     continue
#                 name = str(item.get("name") or "").strip()
#                 if not name:
#                     continue
#                 embeddings: list[np.ndarray] = []
#                 for value in item.get("embeddings", []):
#                     try:
#                         vector = _normalize(value)
#                     except (TypeError, ValueError):
#                         continue
#                     if vector.size:
#                         embeddings.append(vector)
#                 if not embeddings:
#                     continue
#                 self._entries.append(
#                     GalleryEntry(
#                         name=name,
#                         allow=bool(item.get("allow", False)),
#                         embeddings=embeddings,
#                         created=str(item.get("created") or ""),
#                         updated=str(item.get("updated") or ""),
#                     )
#                 )

#             try:
#                 self._mtime = self.path.stat().st_mtime
#             except OSError:
#                 self._mtime = 0.0

#     def reload_if_changed(self) -> bool:
#         """Reload when another process (the enrollment CLI) wrote the file."""

#         try:
#             mtime = self.path.stat().st_mtime
#         except OSError:
#             mtime = 0.0
#         if mtime == self._mtime:
#             return False
#         self.load()
#         return True

#     # ------------------------------------------------------------------ save
#     def save(self) -> None:
#         with self._lock:
#             data = {
#                 "version": GALLERY_VERSION,
#                 "model": self.model or self.stored_model,
#                 "faces": [
#                     {
#                         "name": entry.name,
#                         "allow": bool(entry.allow),
#                         "created": entry.created,
#                         "updated": entry.updated,
#                         "embeddings": [
#                             [round(float(value), 6) for value in vector]
#                             for vector in entry.embeddings
#                         ],
#                     }
#                     for entry in self._entries
#                 ],
#             }
#             self.path.parent.mkdir(parents=True, exist_ok=True)
#             temporary = self.path.with_suffix(self.path.suffix + ".tmp")
#             temporary.write_text(
#                 json.dumps(data, ensure_ascii=False, separators=(",", ":")),
#                 encoding="utf-8",
#             )
#             os.replace(temporary, self.path)
#             try:
#                 self._mtime = self.path.stat().st_mtime
#             except OSError:
#                 self._mtime = 0.0

#     # --------------------------------------------------------------- editing
#     def get(self, name: str) -> GalleryEntry | None:
#         wanted = name.strip().casefold()
#         with self._lock:
#             for entry in self._entries:
#                 if entry.name.casefold() == wanted:
#                     return entry
#         return None

#     def add(
#         self,
#         name: str,
#         embeddings: Iterable[Iterable[float]],
#         allow: bool = True,
#         replace: bool = True,
#     ) -> GalleryEntry:
#         name = name.strip()
#         if not name:
#             raise ValueError("A name is required")
#         vectors = [_normalize(vector) for vector in embeddings]
#         vectors = [vector for vector in vectors if vector.size]
#         if not vectors:
#             raise ValueError("At least one face embedding is required")

#         now = _iso_now()
#         with self._lock:
#             entry = self.get(name)
#             if entry is None:
#                 entry = GalleryEntry(
#                     name=name,
#                     allow=allow,
#                     embeddings=vectors,
#                     created=now,
#                     updated=now,
#                 )
#                 self._entries.append(entry)
#             else:
#                 if replace:
#                     entry.embeddings = vectors
#                 else:
#                     entry.embeddings.extend(vectors)
#                 entry.allow = allow
#                 entry.updated = now
#             self.save()
#             return entry

#     def remove(self, name: str) -> bool:
#         wanted = name.strip().casefold()
#         with self._lock:
#             before = len(self._entries)
#             self._entries = [e for e in self._entries if e.name.casefold() != wanted]
#             if len(self._entries) == before:
#                 return False
#             self.save()
#             return True

#     def set_allow(self, name: str, allow: bool) -> bool:
#         with self._lock:
#             entry = self.get(name)
#             if entry is None:
#                 return False
#             entry.allow = allow
#             entry.updated = _iso_now()
#             self.save()
#             return True

#     # -------------------------------------------------------------- matching
#     def match(self, embedding: Iterable[float]) -> Match | None:
#         vector = _normalize(embedding)
#         best: Match | None = None
#         with self._lock:
#             for entry in self._entries:
#                 for index, enrolled in enumerate(entry.embeddings):
#                     if enrolled.shape != vector.shape:
#                         continue
#                     similarity = float(np.dot(vector, enrolled))
#                     if best is None or similarity > best.similarity:
#                         best = Match(entry=entry, similarity=similarity, embedding_index=index)
#         return best

#     # ----------------------------------------------------------------- views
#     def entries(self) -> list[GalleryEntry]:
#         with self._lock:
#             return list(self._entries)

#     def public(self) -> dict:
#         with self._lock:
#             return {
#                 "count": len(self._entries),
#                 "model": self.model or self.stored_model,
#                 "names": [
#                     {
#                         "name": entry.name,
#                         "allow": bool(entry.allow),
#                         "samples": entry.samples,
#                         "updated": entry.updated,
#                     }
#                     for entry in self._entries
#                 ],
#             }

#     def summary(self) -> str:
#         with self._lock:
#             if not self._entries:
#                 return "no faces enrolled"
#             return ", ".join(
#                 f"{entry.name}{' (allow)' if entry.allow else ' (deny)'}"
#                 for entry in self._entries
#             )
"""Enrolled face gallery: embeddings + AWS Rekognition face IDs + allow / deny flag.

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
    face_ids: list[str] = field(default_factory=list)
    # Rekognition ExternalImageIds that belong to this person. When a name is
    # changed we keep the old tag here so recognition still finds the entry.
    external_ids: list[str] = field(default_factory=list)
    created: str = ""
    updated: str = ""

    @property
    def samples(self) -> int:
        return max(len(self.embeddings), len(self.face_ids))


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

                face_ids = [
                    str(fid).strip()
                    for fid in item.get("face_ids", [])
                    if str(fid).strip()
                ]
                external_ids = [
                    str(xid).strip()
                    for xid in item.get("external_ids", [])
                    if str(xid).strip()
                ] or [name]

                if not embeddings and not face_ids:
                    continue

                self._entries.append(
                    GalleryEntry(
                        name=name,
                        allow=bool(item.get("allow", False)),
                        embeddings=embeddings,
                        face_ids=face_ids,
                        external_ids=external_ids,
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
                        "face_ids": list(entry.face_ids),
                        "external_ids": list(entry.external_ids) or [entry.name],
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

    def add_rekognition(
        self,
        name: str,
        face_id: str,
        allow: bool = True,
        replace: bool = False,
    ) -> GalleryEntry:
        """Store or append an AWS Rekognition FaceId for a person."""
        name = name.strip()
        face_id = face_id.strip()
        if not name:
            raise ValueError("A name is required")
        if not face_id:
            raise ValueError("A Rekognition face_id is required")

        now = _iso_now()
        with self._lock:
            entry = self.get(name)
            if entry is None:
                entry = GalleryEntry(
                    name=name,
                    allow=allow,
                    face_ids=[face_id],
                    external_ids=[name],
                    created=now,
                    updated=now,
                )
                self._entries.append(entry)
            else:
                if replace:
                    entry.face_ids = [face_id]
                elif face_id not in entry.face_ids:
                    entry.face_ids.append(face_id)
                if name not in entry.external_ids:
                    entry.external_ids.append(name)
                entry.allow = allow
                entry.updated = now
            self.save()
            return entry

    def sync_rekognition_faces(self, remote_faces: list[dict], default_allow: bool = True) -> None:
        """Sync local gallery entries with the faces present in AWS Rekognition."""
        by_name: dict[str, dict] = {}
        for item in remote_faces:
            raw = str(item.get("name") or "").strip()
            fid = str(item.get("face_id") or "").strip()
            if not raw or not fid:
                continue
            name = self.resolve_external(raw)      # canonical name, even after a rename
            group = by_name.setdefault(name, {"fids": [], "aliases": []})
            group["fids"].append(fid)
            if raw not in group["aliases"]:
                group["aliases"].append(raw)

        now = _iso_now()
        with self._lock:
            for name, group in by_name.items():
                entry = self.get(name)
                if entry is None:
                    self._entries.append(
                        GalleryEntry(
                            name=name,
                            allow=default_allow,
                            face_ids=group["fids"],
                            external_ids=group["aliases"],
                            created=now,
                            updated=now,
                        )
                    )
                else:
                    entry.face_ids = group["fids"]
                    for alias in group["aliases"]:
                        if alias not in entry.external_ids:
                            entry.external_ids.append(alias)
                    entry.updated = now
            self.save()

    def remove(self, name: str) -> list[str]:
        """Remove a person by name and return any Rekognition face_ids to delete."""
        wanted = name.strip().casefold()
        with self._lock:
            removed_face_ids: list[str] = []
            kept: list[GalleryEntry] = []
            for entry in self._entries:
                if entry.name.casefold() == wanted:
                    removed_face_ids.extend(entry.face_ids)
                else:
                    kept.append(entry)
            if len(kept) == len(self._entries):
                return []
            self._entries = kept
            self.save()
            return removed_face_ids

    def set_allow(self, name: str, allow: bool) -> bool:
        with self._lock:
            entry = self.get(name)
            if entry is None:
                return False
            entry.allow = allow
            entry.updated = _iso_now()
            self.save()
            return True

    def resolve_external(self, external_id: str) -> str:
        """Map a Rekognition ExternalImageId to the person's current name."""
        wanted = str(external_id or "").strip().casefold()
        if not wanted:
            return external_id
        with self._lock:
            for entry in self._entries:
                names = [entry.name, *entry.external_ids]
                if any(name.strip().casefold() == wanted for name in names):
                    return entry.name
        return external_id

    def rename(self, name: str, new_name: str, face_ids: list[str] | None = None) -> GalleryEntry | None:
        """Change a person's display name, keeping old Rekognition tags as aliases."""
        old = str(name or "").strip()
        new = str(new_name or "").strip()
        if not old or not new:
            raise ValueError("Both the current name and the new name are required")
        with self._lock:
            entry = self.get(old)
            if entry is None:
                return None
            other = self.get(new)
            if other is not None and other is not entry:
                raise ValueError(f"{new} already exists")
            aliases = list(entry.external_ids) or [entry.name]
            if entry.name not in aliases:
                aliases.append(entry.name)
            if new not in aliases:
                aliases.append(new)
            entry.name = new
            entry.external_ids = aliases
            if face_ids is not None:
                entry.face_ids = list(face_ids)
            entry.updated = _iso_now()
            self.save()
            return entry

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