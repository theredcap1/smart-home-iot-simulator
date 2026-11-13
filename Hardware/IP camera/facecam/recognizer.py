"""InsightFace wrapper: detect faces, embed them and match the gallery."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import numpy as np

from .config import ROOT, RecognitionConfig
from .gallery import Gallery


@dataclass
class FaceResult:
    bbox: tuple[int, int, int, int]
    det_score: float
    embedding: np.ndarray | None = None
    name: str | None = None
    similarity: float = 0.0
    known: bool = False
    allowed: bool = False

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "known": self.known,
            "allowed": self.allowed,
            "similarity": round(float(self.similarity), 3),
            "det_score": round(float(self.det_score), 3),
            "bbox": [int(value) for value in self.bbox],
        }


@dataclass
class Analysis:
    faces: list[FaceResult] = field(default_factory=list)
    inference_ms: float = 0.0


class FaceRecognizer:
    def __init__(
        self,
        cfg: RecognitionConfig,
        gallery: Gallery,
        logger: Callable[[str], None] = print,
    ):
        # Import here so ``--help`` and the gallery CLI stay fast.
        from insightface.app import FaceAnalysis

        self.cfg = cfg
        self.gallery = gallery
        self.logger = logger
        model_root = Path(cfg.model_root).expanduser()
        if not model_root.is_absolute():
            model_root = ROOT / model_root
        self.logger(f"model: loading {cfg.model} (first run downloads it)")
        started = time.perf_counter()
        self.app = FaceAnalysis(
            name=cfg.model,
            root=str(model_root),
            allowed_modules=["detection", "recognition"],
        )
        self.app.prepare(
            ctx_id=cfg.ctx_id,
            det_size=(cfg.det_size, cfg.det_size),
            det_thresh=cfg.det_thresh,
        )
        self.load_s = time.perf_counter() - started
        self.logger(f"model: ready in {self.load_s:.1f}s on {'CPU' if cfg.ctx_id < 0 else 'GPU'}")

    def analyze(self, frame: np.ndarray) -> Analysis:
        """Detect, embed and match every face in a BGR frame."""

        started = time.perf_counter()
        raw_faces = self.app.get(frame, max_num=self.cfg.max_faces)
        results: list[FaceResult] = []

        for face in raw_faces:
            x1, y1, x2, y2 = (int(value) for value in face.bbox)
            width, height = x2 - x1, y2 - y1
            if min(width, height) < self.cfg.min_face_px:
                continue

            embedding = getattr(face, "normed_embedding", None)
            result = FaceResult(
                bbox=(x1, y1, x2, y2),
                det_score=float(face.det_score),
                embedding=embedding,
            )

            if embedding is not None:
                match = self.gallery.match(embedding)
                if match is not None:
                    result.similarity = match.similarity
                    if match.similarity >= self.cfg.threshold:
                        result.name = match.entry.name
                        result.known = True
                        result.allowed = bool(match.entry.allow)

            results.append(result)

        results.sort(key=lambda item: (item.bbox[2] - item.bbox[0]) * (item.bbox[3] - item.bbox[1]), reverse=True)
        return Analysis(
            faces=results,
            inference_ms=(time.perf_counter() - started) * 1000.0,
        )

    def embed_frame(self, frame: np.ndarray) -> list[tuple[object, np.ndarray]]:
        """Return ``(face, embedding)`` pairs, largest face first (enrollment)."""

        raw_faces = self.app.get(frame, max_num=self.cfg.max_faces)
        found: list[tuple[object, np.ndarray]] = []
        for face in raw_faces:
            embedding = getattr(face, "normed_embedding", None)
            if embedding is not None:
                found.append((face, embedding))

        def area(item: tuple[object, np.ndarray]) -> float:
            bbox = item[0].bbox
            return float((bbox[2] - bbox[0]) * (bbox[3] - bbox[1]))

        found.sort(key=area, reverse=True)
        return found
