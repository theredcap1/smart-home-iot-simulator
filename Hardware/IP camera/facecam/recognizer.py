# """InsightFace wrapper: detect faces, embed them and match the gallery."""

# from __future__ import annotations

# import time
# from dataclasses import dataclass, field
# from pathlib import Path
# from typing import Callable

# import numpy as np

# from .config import ROOT, RecognitionConfig
# from .gallery import Gallery


# @dataclass
# class FaceResult:
#     bbox: tuple[int, int, int, int]
#     det_score: float
#     embedding: np.ndarray | None = None
#     name: str | None = None
#     similarity: float = 0.0
#     known: bool = False
#     allowed: bool = False

#     def to_dict(self) -> dict:
#         return {
#             "name": self.name,
#             "known": self.known,
#             "allowed": self.allowed,
#             "similarity": round(float(self.similarity), 3),
#             "det_score": round(float(self.det_score), 3),
#             "bbox": [int(value) for value in self.bbox],
#         }


# @dataclass
# class Analysis:
#     faces: list[FaceResult] = field(default_factory=list)
#     inference_ms: float = 0.0


# class FaceRecognizer:
#     def __init__(
#         self,
#         cfg: RecognitionConfig,
#         gallery: Gallery,
#         logger: Callable[[str], None] = print,
#     ):
#         # Import here so ``--help`` and the gallery CLI stay fast.
#         from insightface.app import FaceAnalysis

#         self.cfg = cfg
#         self.gallery = gallery
#         self.logger = logger
#         model_root = Path(cfg.model_root).expanduser()
#         if not model_root.is_absolute():
#             model_root = ROOT / model_root
#         self.logger(f"model: loading {cfg.model} (first run downloads it)")
#         started = time.perf_counter()
#         self.app = FaceAnalysis(
#             name=cfg.model,
#             root=str(model_root),
#             allowed_modules=["detection", "recognition"],
#         )
#         self.app.prepare(
#             ctx_id=cfg.ctx_id,
#             det_size=(cfg.det_size, cfg.det_size),
#             det_thresh=cfg.det_thresh,
#         )
#         self.load_s = time.perf_counter() - started
#         self.logger(f"model: ready in {self.load_s:.1f}s on {'CPU' if cfg.ctx_id < 0 else 'GPU'}")

#     def analyze(self, frame: np.ndarray) -> Analysis:
#         """Detect, embed and match every face in a BGR frame."""

#         started = time.perf_counter()
#         raw_faces = self.app.get(frame, max_num=self.cfg.max_faces)
#         results: list[FaceResult] = []

#         for face in raw_faces:
#             x1, y1, x2, y2 = (int(value) for value in face.bbox)
#             width, height = x2 - x1, y2 - y1
#             if min(width, height) < self.cfg.min_face_px:
#                 continue

#             embedding = getattr(face, "normed_embedding", None)
#             result = FaceResult(
#                 bbox=(x1, y1, x2, y2),
#                 det_score=float(face.det_score),
#                 embedding=embedding,
#             )

#             if embedding is not None:
#                 match = self.gallery.match(embedding)
#                 if match is not None:
#                     result.similarity = match.similarity
#                     if match.similarity >= self.cfg.threshold:
#                         result.name = match.entry.name
#                         result.known = True
#                         result.allowed = bool(match.entry.allow)

#             results.append(result)

#         results.sort(key=lambda item: (item.bbox[2] - item.bbox[0]) * (item.bbox[3] - item.bbox[1]), reverse=True)
#         return Analysis(
#             faces=results,
#             inference_ms=(time.perf_counter() - started) * 1000.0,
#         )

#     def embed_frame(self, frame: np.ndarray) -> list[tuple[object, np.ndarray]]:
#         """Return ``(face, embedding)`` pairs, largest face first (enrollment)."""

#         raw_faces = self.app.get(frame, max_num=self.cfg.max_faces)
#         found: list[tuple[object, np.ndarray]] = []
#         for face in raw_faces:
#             embedding = getattr(face, "normed_embedding", None)
#             if embedding is not None:
#                 found.append((face, embedding))

#         def area(item: tuple[object, np.ndarray]) -> float:
#             bbox = item[0].bbox
#             return float((bbox[2] - bbox[0]) * (bbox[3] - bbox[1]))

#         found.sort(key=area, reverse=True)
#         return found

"""AWS Rekognition-backed face recognition and enrollment engine."""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

import boto3
from botocore.exceptions import ClientError
import cv2
import numpy as np

from .config import RecognitionConfig
from .gallery import Gallery


@dataclass
class FaceResult:
    bbox: tuple[int, int, int, int]
    det_score: float
    name: str
    similarity: float
    known: bool
    allowed: bool
    face_id: str = ""

    def to_dict(self) -> dict:
        x1, y1, x2, y2 = self.bbox
        return {
            "bbox": [int(x1), int(y1), int(x2), int(y2)],
            "det_score": round(float(self.det_score), 3),
            "name": self.name,
            "similarity": round(float(self.similarity), 3),
            "known": bool(self.known),
            "allowed": bool(self.allowed),
            "face_id": self.face_id,
        }


@dataclass
class AnalysisResult:
    faces: list[FaceResult]
    inference_ms: float


class FaceRecognizer:
    """AWS Rekognition client compatible with FaceCam's RecognitionWorker."""

    def __init__(
        self,
        cfg: RecognitionConfig,
        gallery: Gallery,
        logger: Optional[Callable[[str], None]] = None,
    ) -> None:
        self.cfg = cfg
        self.gallery = gallery
        self.logger = logger or print

        self.collection_id = getattr(cfg, "collection_id", None) or "garage-allowed-faces"
        self.region_name = getattr(cfg, "region", None) or getattr(cfg, "region_name", None) or "us-east-1"
        # Keep the enrolled JPEGs so a label can be changed later: Rekognition
        # has no "rename" API, so we re-index the same photo with a new label.
        self.faces_dir = Path(self.gallery.path).parent / "faces"

        # Config threshold is typically 0.0-1.0 (e.g. 0.45 or 0.80); Rekognition expects 0-100.
        raw_thresh = float(getattr(cfg, "threshold", 0.80))
        self.similarity_threshold = raw_thresh * 100.0 if raw_thresh <= 1.0 else raw_thresh

        started = time.perf_counter()
        self.client = boto3.client("rekognition", region_name=self.region_name)

        try:
            self.client.describe_collection(CollectionId=self.collection_id)
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code == "ResourceNotFoundException":
                self.client.create_collection(CollectionId=self.collection_id)
                self.logger(f"rekognition: created collection '{self.collection_id}'")
            else:
                raise

        self.load_s = time.perf_counter() - started
        self.logger(
            f"model: AWS Rekognition ready (collection={self.collection_id}, "
            f"threshold={self.similarity_threshold:.0f}%)"
        )

    def _save_face_image(self, face_id: str, jpeg: bytes) -> None:
        try:
            self.faces_dir.mkdir(parents=True, exist_ok=True)
            (self.faces_dir / f"{face_id}.jpg").write_bytes(jpeg)
        except OSError as exc:
            self.logger(f"face image cache: WARNING - could not save {face_id}: {exc}")

    def _face_image(self, face_id: str, supplied: bytes | None = None) -> bytes | None:
        if supplied:
            return supplied
        try:
            path = self.faces_dir / f"{face_id}.jpg"
            return path.read_bytes() if path.is_file() else None
        except OSError:
            return None

    def analyze(self, frame: np.ndarray) -> AnalysisResult:
        """Analyze a BGR frame against the AWS Rekognition collection."""
        started = time.perf_counter()
        if frame is None or frame.size == 0:
            return AnalysisResult(faces=[], inference_ms=0.0)

        height, width = frame.shape[:2]
        ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
        if not ok:
            raise RuntimeError("Could not encode frame to JPEG")

        try:
            resp = self.client.search_faces_by_image(
                CollectionId=self.collection_id,
                Image={"Bytes": buf.tobytes()},
                FaceMatchThreshold=self.similarity_threshold,
                MaxFaces=5,
            )
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code == "InvalidParameterException":
                # Rekognition returns InvalidParameterException when there are 0 faces in the image
                ms = (time.perf_counter() - started) * 1000.0
                return AnalysisResult(faces=[], inference_ms=ms)
            raise RuntimeError(f"Rekognition error ({code}): {exc}") from exc

        searched_box = resp.get("SearchedFaceBoundingBox") or {}
        searched_conf = float(resp.get("SearchedFaceConfidence") or 0.0) / 100.0

        def _to_px(box: dict) -> tuple[int, int, int, int]:
            left = float(box.get("Left", 0.25))
            top = float(box.get("Top", 0.2))
            bw = float(box.get("Width", 0.5))
            bh = float(box.get("Height", 0.6))
            x1 = max(0, int(left * width))
            y1 = max(0, int(top * height))
            x2 = min(width, int((left + bw) * width))
            y2 = min(height, int((top + bh) * height))
            return (x1, y1, x2, y2)

        faces: list[FaceResult] = []
        matches = resp.get("FaceMatches", [])

        if matches:
            best = max(matches, key=lambda m: float(m.get("Similarity", 0.0)))
            face_meta = best.get("Face", {})
            name = self.gallery.resolve_external(str(face_meta.get("ExternalImageId") or "unknown"))
            sim = float(best.get("Similarity", 0.0)) / 100.0
            face_id = str(face_meta.get("FaceId") or "")

            entry = self.gallery.get(name)
            # If the face is in the AWS Rekognition collection, allow by default unless explicitly denied in gallery
            allowed = entry.allow if entry is not None else True

            box = searched_box if searched_box else face_meta.get("BoundingBox", {})
            faces.append(
                FaceResult(
                    bbox=_to_px(box),
                    det_score=searched_conf or 0.99,
                    name=name,
                    similarity=sim,
                    known=True,
                    allowed=allowed,
                    face_id=face_id,
                )
            )
        elif searched_box:
            # A face was seen by Rekognition, but did not match any enrolled face above threshold
            faces.append(
                FaceResult(
                    bbox=_to_px(searched_box),
                    det_score=searched_conf or 0.95,
                    name="Unknown",
                    similarity=0.0,
                    known=False,
                    allowed=False,
                    face_id="",
                )
            )

        ms = (time.perf_counter() - started) * 1000.0
        return AnalysisResult(faces=faces, inference_ms=ms)

    def enroll(self, frame: np.ndarray, name: str) -> dict:
        """Index a face from a BGR frame directly into the AWS Rekognition collection."""
        if frame is None or frame.size == 0:
            raise ValueError("No valid image frame provided")

        clean_id = "".join(
            ch if (ch.isalnum() or ch in "_.-:") else "_" for ch in name.strip()
        )
        if not clean_id:
            raise ValueError("Name must contain at least one letter or number")

        ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
        if not ok:
            raise RuntimeError("Could not encode frame to JPEG")

        try:
            resp = self.client.index_faces(
                CollectionId=self.collection_id,
                Image={"Bytes": buf.tobytes()},
                ExternalImageId=clean_id,
                MaxFaces=1,
                QualityFilter="AUTO",
            )
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            raise RuntimeError(f"Rekognition index_faces error ({code}): {exc}") from exc

        records = resp.get("FaceRecords", [])
        if not records:
            raise ValueError(
                "No clear face detected in the image. Face the camera directly and try again."
            )

        face_record = records[0].get("Face", {})
        face_id = str(face_record.get("FaceId") or "")
        self._save_face_image(face_id, buf.tobytes())
        self.logger(f"enroll: indexed '{clean_id}' in AWS Rekognition (FaceId={face_id})")
        return {"name": clean_id, "face_id": face_id}

    def list_enrolled_faces(self) -> list[dict]:
        """List all faces currently indexed in the AWS Rekognition collection."""
        faces: list[dict] = []
        pagination_token: Optional[str] = None
        while True:
            kwargs: dict = {"CollectionId": self.collection_id, "MaxResults": 100}
            if pagination_token:
                kwargs["NextToken"] = pagination_token
            resp = self.client.list_faces(**kwargs)
            for f in resp.get("Faces", []):
                faces.append(
                    {
                        "name": f.get("ExternalImageId", ""),
                        "face_id": f.get("FaceId", ""),
                    }
                )
            pagination_token = resp.get("NextToken")
            if not pagination_token:
                break
        return faces

    def delete_face(self, face_id: str) -> None:
        """Delete a single FaceId from the AWS Rekognition collection."""
        if not face_id:
            return
        self.client.delete_faces(CollectionId=self.collection_id, FaceIds=[face_id])
        self.logger(f"enroll: deleted FaceId={face_id} from '{self.collection_id}'")

    def relabel_faces(
        self, face_ids: list[str], new_name: str, image_bytes: bytes | None = None
    ) -> list[str]:
        """Change the Rekognition ExternalImageId (label) of already-enrolled faces.

        Rekognition cannot edit a FaceId, so the photo is indexed again with the
        new label and the old FaceIds are deleted only after that succeeds.
        Photos enrolled through the dashboard are kept in data/faces; faces
        created with the AWS CLI need their image supplied by the user.
        """
        clean_id = "".join(
            ch if (ch.isalnum() or ch in "_.-:") else "_" for ch in str(new_name).strip()
        )
        if not clean_id:
            raise ValueError("The new name must contain a letter or a number")

        sources: list[tuple[str, bytes]] = []
        for fid in face_ids:
            image = self._face_image(fid, image_bytes)
            if image is None:
                raise ValueError(
                    "No photo is stored for this face. Choose the original image "
                    "(e.g. WIN_20261201_22_28_32_Pro.jpg) to update its AWS label."
                )
            sources.append((fid, image))

        new_ids: list[str] = []
        try:
            for old_id, image in sources:
                resp = self.client.index_faces(
                    CollectionId=self.collection_id,
                    Image={"Bytes": image},
                    ExternalImageId=clean_id,
                    MaxFaces=1,
                    QualityFilter="AUTO",
                )
                records = resp.get("FaceRecords", [])
                if not records:
                    raise ValueError("No clear face was found in the photo")
                new_id = str(records[0].get("Face", {}).get("FaceId") or "")
                if not new_id:
                    raise ValueError("Rekognition did not return a FaceId")
                self._save_face_image(new_id, image)
                new_ids.append(new_id)
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            raise RuntimeError(f"Rekognition re-label error ({code}): {exc}") from exc

        # Only delete the originals once every new face was indexed successfully.
        self.client.delete_faces(CollectionId=self.collection_id, FaceIds=[fid for fid, _ in sources])
        for old_id, _ in sources:
            try:
                (self.faces_dir / f"{old_id}.jpg").unlink(missing_ok=True)
            except OSError:
                pass
        self.logger(
            f"enroll: relabelled {len(new_ids)} face(s) to '{clean_id}' "
            f"in '{self.collection_id}'"
        )
        return new_ids

    def delete_faces_by_name(self, name: str) -> int:
        """Delete all faces matching ExternalImageId == name from AWS Rekognition."""
        wanted = name.strip().casefold()
        matching_ids = [
            item["face_id"]
            for item in self.list_enrolled_faces()
            if item["name"].strip().casefold() == wanted and item["face_id"]
        ]
        if matching_ids:
            self.client.delete_faces(CollectionId=self.collection_id, FaceIds=matching_ids)
            self.logger(f"enroll: deleted {len(matching_ids)} face(s) for '{name}' from AWS Rekognition")
        return len(matching_ids)