"""InsightFace wrapper: detect faces, embed them and match the gallery."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from .config import ROOT, RecognitionConfig
from .gallery import Gallery


@dataclass
class Quality:
    """How trustworthy one detected face is (independent of who it is)."""

    score: float = 0.0       # 0..1 combined
    yaw: float = 0.0         # 0 = frontal, grows as the head turns away
    sharpness: float = 0.0   # Laplacian variance of the 96x96 crop
    usable: bool = False
    reason: str = ""         # why it is unusable ("", "small", "turned", "blurry", "low quality")


@dataclass
class FaceResult:
    bbox: tuple[int, int, int, int]
    det_score: float
    embedding: np.ndarray | None = None
    name: str | None = None
    similarity: float = 0.0
    known: bool = False
    allowed: bool = False
    # Quality gate. An unusable face (turned away, blurred, tiny) is neither a match
    # nor a mismatch for the presence tracker; it is still drawn (grey).
    quality: float = 1.0
    yaw: float = 0.0
    usable: bool = True
    reason: str = ""

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "known": self.known,
            "allowed": self.allowed,
            "similarity": round(float(self.similarity), 3),
            "det_score": round(float(self.det_score), 3),
            "bbox": [int(value) for value in self.bbox],
            "quality": round(float(self.quality), 2),
            "yaw": round(float(self.yaw), 2),
            "usable": bool(self.usable),
            "reason": self.reason,
        }


def yaw_proxy(kps: np.ndarray | None) -> float:
    """Head turn from the 5 landmarks: how far the nose is from the eye midpoint, in eye distances.

    Frontal ~0.0-0.1, about 45 degrees ~0.4-0.5, profile > 0.7.
    """

    if kps is None or len(kps) < 3:
        return 0.0
    left_eye, right_eye, nose = kps[0], kps[1], kps[2]
    eye_dist = abs(float(right_eye[0]) - float(left_eye[0]))
    if eye_dist < 1.0:
        return 1.0
    mid_x = (float(left_eye[0]) + float(right_eye[0])) / 2.0
    return abs(float(nose[0]) - mid_x) / eye_dist


def sharpness_of(frame: np.ndarray, bbox: tuple[int, int, int, int]) -> float:
    """Variance of the Laplacian of the face crop, resized to 96x96 so the value does not depend on face size."""

    x1, y1, x2, y2 = bbox
    height, width = frame.shape[:2]
    x1, y1 = max(0, x1), max(0, y1)
    x2, y2 = min(width, x2), min(height, y2)
    if x2 - x1 < 8 or y2 - y1 < 8:
        return 0.0
    crop = cv2.cvtColor(frame[y1:y2, x1:x2], cv2.COLOR_BGR2GRAY)
    crop = cv2.resize(crop, (96, 96), interpolation=cv2.INTER_AREA)
    return float(cv2.Laplacian(crop, cv2.CV_64F).var())


def assess_quality(
    cfg: RecognitionConfig,
    *,
    det_score: float,
    bbox: tuple[int, int, int, int],
    kps: np.ndarray | None,
    frame: np.ndarray,
) -> Quality:
    """Score one face. Pure function of the numbers it is given (easy to test)."""

    x1, y1, x2, y2 = bbox
    size = min(x2 - x1, y2 - y1)
    yaw = yaw_proxy(kps)
    sharp = sharpness_of(frame, bbox)

    yaw_factor = max(0.0, 1.0 - yaw / (cfg.max_yaw * 2.0))
    sharp_factor = min(1.0, sharp / max(1.0, cfg.min_sharpness * 2.0))
    score = float(max(0.0, min(1.0, det_score * yaw_factor * (0.5 + 0.5 * sharp_factor))))

    reason = ""
    if size < cfg.min_face_px:
        reason = "small"
    elif yaw > cfg.max_yaw:
        reason = "turned"
    elif sharp < cfg.min_sharpness:
        reason = "blurry"
    elif score < cfg.min_quality:
        reason = "low quality"
    return Quality(score=score, yaw=yaw, sharpness=sharp, usable=reason == "", reason=reason)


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
            if min(width, height) < 24:          # not even worth drawing
                continue

            quality = self.assess(face, frame)
            embedding = getattr(face, "normed_embedding", None)
            result = FaceResult(
                bbox=(x1, y1, x2, y2),
                det_score=float(face.det_score),
                embedding=embedding,
                quality=quality.score,
                yaw=quality.yaw,
                usable=quality.usable,
                reason=quality.reason,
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

    def assess(self, face, frame: np.ndarray) -> Quality:
        """Quality of one InsightFace detection (used by analyze() and by enrollment)."""

        x1, y1, x2, y2 = (int(value) for value in face.bbox)
        return assess_quality(
            self.cfg,
            det_score=float(face.det_score),
            bbox=(x1, y1, x2, y2),
            kps=getattr(face, "kps", None),
            frame=frame,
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
