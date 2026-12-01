# """Main service: camera -> recognition -> overlay -> web page -> garage."""

# from __future__ import annotations

# import threading
# import time
# from datetime import datetime

# import cv2

# from .camera import CameraWorker, redact_url
# from .config import AppConfig, GarageConfig, validate_for_run
# from .events import EventLog
# from .garage import GarageController
# from .gallery import Gallery
# from .overlay import draw_overlay
# from .pacing import sleep_until
# from .recognizer import FaceResult, FaceRecognizer
# from .web import FrameHub, WebServer


# def log(message: str) -> None:
#     print(f"[{datetime.now().strftime('%H:%M:%S')}] {message}", flush=True)


# class LiveState:
#     def __init__(self):
#         self.lock = threading.Lock()
#         self.faces: list[FaceResult] = []
#         self.inference_ms = 0.0
#         self.recognition_fps = 0.0
#         self.last_error = ""

#     def update(self, faces: list[FaceResult], inference_ms: float) -> None:
#         with self.lock:
#             self.faces = list(faces)
#             self.inference_ms = inference_ms

#     def set_fps(self, value: float) -> None:
#         with self.lock:
#             self.recognition_fps = value

#     def set_error(self, message: str) -> None:
#         with self.lock:
#             self.last_error = message

#     def snapshot(self) -> tuple[list[FaceResult], float, float, str]:
#         with self.lock:
#             return list(self.faces), self.inference_ms, self.recognition_fps, self.last_error


# def face_summary(faces: list[FaceResult]) -> str:
#     if not faces:
#         return "no face"
#     parts: list[str] = []
#     for face in faces:
#         if face.known and face.allowed:
#             parts.append(f"{face.name} {face.similarity:.2f} ALLOW")
#         elif face.known:
#             parts.append(f"{face.name} {face.similarity:.2f} DENY")
#         else:
#             parts.append(f"Unknown {face.similarity:.2f}")
#     return " | ".join(parts)


# class GarageGate:
#     """Debounce recognition and publish the garage command at most once per cooldown."""

#     def __init__(self, cfg: GarageConfig, events: EventLog):
#         self.cfg = cfg
#         self.events = events
#         self.candidate: str | None = None
#         self.streak = 0
#         self.last_open = 0.0
#         self.last_attempt = 0.0
#         self.last_disabled_log = 0.0

#     def update(self, faces: list[FaceResult], now: float, garage: GarageController | None) -> None:
#         allowed = [face for face in faces if face.known and face.allowed and face.name]
#         if not allowed:
#             self.candidate = None
#             self.streak = 0
#             return

#         best = max(allowed, key=lambda face: face.similarity)
#         if best.name == self.candidate:
#             self.streak += 1
#         else:
#             self.candidate = best.name
#             self.streak = 1

#         if self.streak < self.cfg.confirm_frames:
#             return

#         if garage is None or not self.cfg.enabled:
#             if now - self.last_disabled_log < max(10.0, self.cfg.cooldown_s):
#                 return
#             self.last_disabled_log = now
#             log(
#                 f"garage: DISABLED - would open for {best.name} "
#                 f"({best.similarity:.2f}); set garage.enabled=true to arm it"
#             )
#             self.events.add(
#                 "garage_would_open",
#                 name=best.name,
#                 similarity=round(best.similarity, 3),
#             )
#             self.streak = 0
#             return

#         if now - self.last_open < self.cfg.cooldown_s:
#             return
#         if now - self.last_attempt < self.cfg.retry_s:
#             return
#         self.last_attempt = now

#         sent, message = garage.open(best.name, best.similarity)
#         if sent:
#             self.last_open = now
#             log(f"garage: OPEN sent for {best.name} ({best.similarity:.2f})")
#             self.events.add(
#                 "garage_open",
#                 name=best.name,
#                 similarity=round(best.similarity, 3),
#                 topic=garage.command_topic,
#             )
#         else:
#             log(f"garage: open failed for {best.name}: {message}")
#             self.events.add(
#                 "garage_error",
#                 name=best.name,
#                 similarity=round(best.similarity, 3),
#                 error=message,
#             )
#         self.streak = 0


# class RecognitionWorker:
#     """Run recognition in its own thread so the video stream never waits for it."""

#     def __init__(
#         self,
#         cfg,
#         camera: CameraWorker,
#         recognizer: FaceRecognizer,
#         gallery: Gallery,
#         live: LiveState,
#         events: EventLog,
#         gate: GarageGate,
#         garage: GarageController | None,
#         logger=log,
#     ):
#         self.cfg = cfg
#         self.camera = camera
#         self.recognizer = recognizer
#         self.gallery = gallery
#         self.live = live
#         self.events = events
#         self.gate = gate
#         self.garage = garage
#         self.logger = logger
#         self._stop = threading.Event()
#         self._thread = threading.Thread(
#             target=self._run, name="facecam-recognition", daemon=True
#         )

#     def start(self) -> None:
#         self._thread.start()

#     def stop(self) -> None:
#         self._stop.set()
#         self._thread.join(timeout=3.0)

#     def _run(self) -> None:
#         last_label = ""
#         last_log = 0.0
#         last_frame = None
#         mark = time.time()
#         count = 0
#         # Never spin faster than max_fps: recognition is the expensive part.
#         budget = 1.0 / max(0.5, float(self.cfg.max_fps))

#         while not self._stop.is_set():
#             frame = self.camera.read()
#             if frame is None:
#                 self._stop.wait(0.03)
#                 continue
#             # Analyse each camera frame at most once, so a 5 fps camera is not
#             # run through the model ten times a second for nothing.
#             if frame is last_frame:
#                 self._stop.wait(min(0.02, budget))
#                 continue
#             last_frame = frame

#             started = time.perf_counter()
#             now = time.time()
#             try:
#                 analysis = self.recognizer.analyze(frame.image)
#                 faces = analysis.faces
#                 self.live.update(faces, analysis.inference_ms)
#                 self.live.set_error("")
#             except Exception as exc:
#                 faces = []
#                 self.live.update([], 0.0)
#                 self.live.set_error(str(exc))
#                 if now - last_log > 2.0:
#                     self.logger(f"recognition: error: {exc}")
#                     last_log = now

#             count += 1
#             elapsed = now - mark
#             if elapsed >= 1.0:
#                 self.live.set_fps(count / elapsed)
#                 mark = now
#                 count = 0

#             self.gate.update(faces, now, self.garage)
#             self.gallery.reload_if_changed()

#             label = face_summary(faces)
#             if (label != last_label and faces) or now - last_log > 5.0:
#                 self.logger(label)
#                 last_label = label
#                 last_log = now
#                 if faces:
#                     self.events.add(
#                         "face",
#                         label=label,
#                         faces=[face.to_dict() for face in faces],
#                     )

#             remaining = budget - (time.perf_counter() - started)
#             if remaining > 0:
#                 self._stop.wait(remaining)


# def _garage_disabled_status(cfg: GarageConfig) -> dict:
#     return {
#         "enabled": False,
#         "connected": False,
#         "broker": cfg.broker,
#         "port": cfg.port,
#         "topic": f"{cfg.prefix.rstrip('/')}/{cfg.command_topic.lstrip('/')}",
#         "event_topic": f"{cfg.prefix.rstrip('/')}/{cfg.event_topic.lstrip('/')}" if cfg.event_topic else "",
#         "last_open": None,
#         "last_error": "",
#         "cooldown_s": cfg.cooldown_s,
#     }


# def run(cfg: AppConfig, *, window: bool = False) -> int:
#     validate_for_run(cfg)

#     log("FaceCam starting")
#     log(f"camera: {redact_url(cfg.camera.url)} ({cfg.camera.mode})")
#     log(f"model: {cfg.recognition.model}, threshold {cfg.recognition.threshold}")

#     gallery = Gallery(cfg.gallery_path, model=cfg.recognition.model)
#     if gallery.warning:
#         log(f"gallery: WARNING - {gallery.warning}")
#     log(f"gallery: {gallery.summary()}")
#     if not gallery.entries():
#         log("gallery: no faces yet - run enroll.bat --name <you> --allow")

#     recognizer = FaceRecognizer(cfg.recognition, gallery, logger=log)

#     events = EventLog(cfg.events_path, keep=cfg.storage.events_keep)
#     camera = CameraWorker(cfg.camera, logger=log)
#     camera.start()

#     live = LiveState()
#     hub = FrameHub()
#     garage = GarageController(cfg.garage, logger=log) if cfg.garage.enabled else None
#     if garage is not None:
#         garage.start()
#     else:
#         log("garage: DISABLED (safe default; recognition and preview still work)")

#     started_at = time.time()
#     stream_stats = {"fps": 0.0, "frames": 0}

#     def status() -> dict:
#         now = time.time()
#         faces, inference_ms, recognition_fps, last_error = live.snapshot()
#         last_frame_age = (
#             round(now - camera.last_frame_time, 2) if camera.last_frame_time else None
#         )
#         return {
#             "ok": True,
#             "title": cfg.web.title,
#             "uptime_s": round(now - started_at, 1),
#             "camera": {
#                 "connected": camera.connected,
#                 "url": redact_url(cfg.camera.url),
#                 "width": camera.width,
#                 "height": camera.height,
#                 "fps": round(camera.fps, 1),
#                 "frames": camera.frames,
#                 "last_frame_age_s": last_frame_age,
#                 "error": camera.error,
#             },
#             "model": {
#                 "name": cfg.recognition.model,
#                 "threshold": cfg.recognition.threshold,
#                 "det_size": cfg.recognition.det_size,
#                 "load_s": round(recognizer.load_s, 1),
#             },
#             "recognition": {
#                 "fps": round(recognition_fps, 1),
#                 "inference_ms": round(inference_ms, 1),
#                 "faces": [face.to_dict() for face in faces],
#                 "error": last_error,
#             },
#             "stream": {
#                 "fps": round(stream_stats["fps"], 1),
#                 "frames": stream_stats["frames"],
#             },
#             "garage": garage.status() if garage is not None else _garage_disabled_status(cfg.garage),
#             "gallery": gallery.public(),
#             "events": events.recent(15),
#         }

#     try:
#         web = WebServer(cfg.web, hub, status, cfg.web_dir, logger=log)
#     except OSError as exc:
#         raise SystemExit(
#             f"Cannot start the web page on {cfg.web.host}:{cfg.web.port}: {exc}. "
#             "Change web.port in config.json."
#         ) from exc
#     web.start()
#     log(f"open the live page: {web.url}")

#     gate = GarageGate(cfg.garage, events)
#     worker = RecognitionWorker(
#         cfg.recognition,
#         camera,
#         recognizer,
#         gallery,
#         live,
#         events,
#         gate,
#         garage,
#         logger=log,
#     )
#     worker.start()
#     last_camera_connected = False
#     last_frame = None
#     window_ok = window
#     pub_mark = time.perf_counter()
#     pub_count = 0
#     # The camera thread delivers frames as fast as the phone sends them. Cap
#     # the annotated stream so JPEG encoding never eats a whole core, and never
#     # re-render a frame that was already published.
#     stream_interval = 1.0 / max(0.5, float(cfg.web.stream_fps))

#     log("ready - Ctrl+C to stop")

#     try:
#         while True:
#             frame = camera.read()
#             if frame is None:
#                 if window_ok:
#                     try:
#                         key = cv2.waitKey(1) & 0xFF
#                         if key in (27, ord("q")):
#                             break
#                     except cv2.error:
#                         window_ok = False
#                 time.sleep(0.02)
#                 continue

#             if frame is last_frame:
#                 time.sleep(0.002)
#                 continue
#             last_frame = frame
#             frame_started = time.perf_counter()

#             if camera.connected != last_camera_connected:
#                 last_camera_connected = camera.connected
#                 events.add("camera", connected=camera.connected, error=camera.error)
#                 if camera.connected:
#                     log("camera: receiving frames")
#                 else:
#                     log(f"camera: lost ({camera.error})")

#             # The stream only reads the latest recognition result; it never runs
#             # the model itself, so a slow frame cannot stall the video.
#             faces, inference_ms, recognition_fps, _ = live.snapshot()

#             garage_status = (
#                 garage.status() if garage is not None else _garage_disabled_status(cfg.garage)
#             )
#             if not garage_status["enabled"]:
#                 garage_label = "GARAGE OFF"
#             elif garage_status["connected"]:
#                 garage_label = "GARAGE ARMED"
#             else:
#                 garage_label = "GARAGE MQTT..."
#             if garage_status.get("last_open"):
#                 garage_label = f"OPEN {garage_status['last_open']}"

#             annotated = draw_overlay(
#                 frame.image,
#                 faces,
#                 camera_fps=camera.fps,
#                 recognition_fps=recognition_fps,
#                 inference_ms=inference_ms,
#                 garage_label=garage_label,
#                 garage_ok=bool(garage_status["enabled"] and garage_status["connected"]),
#                 title=cfg.web.title,
#             )
#             ok, buffer = cv2.imencode(
#                 ".jpg",
#                 annotated,
#                 [int(cv2.IMWRITE_JPEG_QUALITY), int(cfg.web.jpeg_quality)],
#             )
#             if ok:
#                 hub.publish(buffer.tobytes())
#                 pub_count += 1
#                 stream_stats["frames"] += 1
#                 pub_now = time.perf_counter()
#                 if pub_now - pub_mark >= 1.0:
#                     stream_stats["fps"] = pub_count / (pub_now - pub_mark)
#                     pub_mark = pub_now
#                     pub_count = 0

#             if window_ok:
#                 try:
#                     cv2.imshow("FaceCam", annotated)
#                     key = cv2.waitKey(1) & 0xFF
#                     if key in (27, ord("q")):
#                         break
#                 except cv2.error as exc:
#                     window_ok = False
#                     log(f"window: disabled ({exc})")

#             sleep_until(frame_started + stream_interval)

#     except KeyboardInterrupt:
#         log("stopping")
#     finally:
#         worker.stop()
#         camera.stop()
#         web.stop()
#         if garage is not None:
#             garage.close()
#         cv2.destroyAllWindows()

#     return 0
"""Main service: camera -> recognition -> overlay -> web page -> garage."""

from __future__ import annotations

import base64
import threading
import time
from datetime import datetime

import cv2
import numpy as np

from .camera import CameraWorker, redact_url
from .config import AppConfig, GarageConfig, validate_for_run
from .events import EventLog
from .garage import GarageController
from .gallery import Gallery
from .overlay import draw_overlay
from .pacing import sleep_until
from .recognizer import FaceResult, FaceRecognizer
from .web import FrameHub, WebServer


def log(message: str) -> None:
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {message}", flush=True)


class LiveState:
    def __init__(self):
        self.lock = threading.Lock()
        self.faces: list[FaceResult] = []
        self.inference_ms = 0.0
        self.recognition_fps = 0.0
        self.last_error = ""

    def update(self, faces: list[FaceResult], inference_ms: float) -> None:
        with self.lock:
            self.faces = list(faces)
            self.inference_ms = inference_ms

    def set_fps(self, value: float) -> None:
        with self.lock:
            self.recognition_fps = value

    def set_error(self, message: str) -> None:
        with self.lock:
            self.last_error = message

    def snapshot(self) -> tuple[list[FaceResult], float, float, str]:
        with self.lock:
            return list(self.faces), self.inference_ms, self.recognition_fps, self.last_error


def face_summary(faces: list[FaceResult]) -> str:
    if not faces:
        return "no face"
    parts: list[str] = []
    for face in faces:
        if face.known and face.allowed:
            parts.append(f"{face.name} {face.similarity:.2f} ALLOW")
        elif face.known:
            parts.append(f"{face.name} {face.similarity:.2f} DENY")
        else:
            parts.append(f"Unknown {face.similarity:.2f}")
    return " | ".join(parts)


class GarageGate:
    """Debounce recognition and publish the garage command at most once per cooldown."""

    def __init__(self, cfg: GarageConfig, events: EventLog):
        self.cfg = cfg
        self.events = events
        self.candidate: str | None = None
        self.streak = 0
        self.last_open = 0.0
        self.last_attempt = 0.0
        self.last_disabled_log = 0.0

    def update(self, faces: list[FaceResult], now: float, garage: GarageController | None) -> None:
        allowed = [face for face in faces if face.known and face.allowed and face.name]
        if not allowed:
            self.candidate = None
            self.streak = 0
            return

        best = max(allowed, key=lambda face: face.similarity)
        if best.name == self.candidate:
            self.streak += 1
        else:
            self.candidate = best.name
            self.streak = 1

        if self.streak < self.cfg.confirm_frames:
            return

        if garage is None or not self.cfg.enabled:
            if now - self.last_disabled_log < max(10.0, self.cfg.cooldown_s):
                return
            self.last_disabled_log = now
            log(
                f"garage: DISABLED - would open for {best.name} "
                f"({best.similarity:.2f}); set garage.enabled=true to arm it"
            )
            self.events.add(
                "garage_would_open",
                name=best.name,
                similarity=round(best.similarity, 3),
            )
            self.streak = 0
            return

        if now - self.last_open < self.cfg.cooldown_s:
            return
        if now - self.last_attempt < self.cfg.retry_s:
            return
        self.last_attempt = now

        sent, message = garage.open(best.name, best.similarity)
        if sent:
            self.last_open = now
            log(f"garage: OPEN sent for {best.name} ({best.similarity:.2f})")
            self.events.add(
                "garage_open",
                name=best.name,
                similarity=round(best.similarity, 3),
                topic=garage.command_topic,
            )
        else:
            log(f"garage: open failed for {best.name}: {message}")
            self.events.add(
                "garage_error",
                name=best.name,
                similarity=round(best.similarity, 3),
                error=message,
            )
        self.streak = 0


class RecognitionWorker:
    """Run recognition in its own thread so the video stream never waits for it."""

    def __init__(
        self,
        cfg,
        camera: CameraWorker,
        recognizer: FaceRecognizer,
        gallery: Gallery,
        live: LiveState,
        events: EventLog,
        gate: GarageGate,
        garage: GarageController | None,
        logger=log,
    ):
        self.cfg = cfg
        self.camera = camera
        self.recognizer = recognizer
        self.gallery = gallery
        self.live = live
        self.events = events
        self.gate = gate
        self.garage = garage
        self.logger = logger
        self._stop = threading.Event()
        self._thread = threading.Thread(
            target=self._run, name="facecam-recognition", daemon=True
        )

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=3.0)

    def _run(self) -> None:
        last_label = ""
        last_log = 0.0
        last_frame = None
        mark = time.time()
        count = 0
        budget = 1.0 / max(0.5, float(self.cfg.max_fps))

        while not self._stop.is_set():
            frame = self.camera.read()
            if frame is None:
                self._stop.wait(0.03)
                continue
            if frame is last_frame:
                self._stop.wait(min(0.02, budget))
                continue
            last_frame = frame

            started = time.perf_counter()
            now = time.time()
            try:
                analysis = self.recognizer.analyze(frame.image)
                faces = analysis.faces
                self.live.update(faces, analysis.inference_ms)
                self.live.set_error("")
            except Exception as exc:
                faces = []
                self.live.update([], 0.0)
                self.live.set_error(str(exc))
                if now - last_log > 2.0:
                    self.logger(f"recognition: error: {exc}")
                    last_log = now

            count += 1
            elapsed = now - mark
            if elapsed >= 1.0:
                self.live.set_fps(count / elapsed)
                mark = now
                count = 0

            self.gate.update(faces, now, self.garage)
            self.gallery.reload_if_changed()

            label = face_summary(faces)
            if (label != last_label and faces) or now - last_log > 5.0:
                self.logger(label)
                last_label = label
                last_log = now
                if faces:
                    self.events.add(
                        "face",
                        label=label,
                        faces=[face.to_dict() for face in faces],
                    )

            remaining = budget - (time.perf_counter() - started)
            if remaining > 0:
                self._stop.wait(remaining)


def _garage_disabled_status(cfg: GarageConfig) -> dict:
    return {
        "enabled": False,
        "connected": False,
        "broker": cfg.broker,
        "port": cfg.port,
        "topic": f"{cfg.prefix.rstrip('/')}/{cfg.command_topic.lstrip('/')}",
        "event_topic": f"{cfg.prefix.rstrip('/')}/{cfg.event_topic.lstrip('/')}" if cfg.event_topic else "",
        "last_open": None,
        "last_error": "",
        "cooldown_s": cfg.cooldown_s,
    }


def _decode_image_bytes(image_base64: str) -> bytes:
    raw = image_base64.strip()
    if "," in raw and raw.startswith("data:"):
        raw = raw.split(",", 1)[1]
    binary = base64.b64decode(raw, validate=False)
    if not binary:
        raise ValueError("Empty image")
    return binary


def _decode_image_payload(image_base64: str) -> np.ndarray:
    binary = _decode_image_bytes(image_base64)
    arr = np.frombuffer(binary, dtype=np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Invalid image data")
    return frame


def run(cfg: AppConfig, *, window: bool = False) -> int:
    validate_for_run(cfg)

    log("FaceCam starting")
    log(f"camera: {redact_url(cfg.camera.url)} ({cfg.camera.mode})")
    log(f"model: {cfg.recognition.model}, threshold {cfg.recognition.threshold}")

    gallery = Gallery(cfg.gallery_path, model=cfg.recognition.model)
    if gallery.warning:
        log(f"gallery: WARNING - {gallery.warning}")

    recognizer = FaceRecognizer(cfg.recognition, gallery, logger=log)

    # Sync existing AWS Rekognition faces into local gallery metadata on startup
    try:
        remote_faces = recognizer.list_enrolled_faces()
        if remote_faces:
            gallery.sync_rekognition_faces(remote_faces, default_allow=True)
    except Exception as exc:
        log(f"gallery: WARNING - could not sync Rekognition faces: {exc}")

    log(f"gallery: {gallery.summary()}")

    events = EventLog(cfg.events_path, keep=cfg.storage.events_keep)
    camera = CameraWorker(cfg.camera, logger=log)
    camera.start()

    live = LiveState()
    hub = FrameHub()
    garage = GarageController(cfg.garage, logger=log) if cfg.garage.enabled else None
    if garage is not None:
        garage.start()
    else:
        log("garage: DISABLED (safe default; recognition and preview still work)")

    started_at = time.time()
    stream_stats = {"fps": 0.0, "frames": 0}

    def enroll_handler(payload: dict) -> dict:
        name = str(payload.get("name") or "").strip()
        if not name:
            raise ValueError("Name is required")
        allow = bool(payload.get("allow", True))
        image_b64 = payload.get("image_base64") or payload.get("image")

        if image_b64:
            target_frame = _decode_image_payload(str(image_b64))
        else:
            cam_frame = camera.read()
            if cam_frame is None or cam_frame.image is None:
                raise RuntimeError("No live camera frame available yet. Ensure the camera is streaming.")
            target_frame = cam_frame.image.copy()

        res = recognizer.enroll(target_frame, name)
        gallery.add_rekognition(res["name"], face_id=res["face_id"], allow=allow, replace=False)
        events.add("enroll", name=res["name"], allow=allow, face_id=res["face_id"])
        return {
            "ok": True,
            "name": res["name"],
            "allow": allow,
            "face_id": res["face_id"],
            "gallery": gallery.public(),
        }

    def remove_handler(name: str) -> dict:
        clean = name.strip()
        if not clean:
            raise ValueError("Name is required")
        face_ids = gallery.remove(clean)
        for fid in face_ids:
            recognizer.delete_face(fid)
        recognizer.delete_faces_by_name(clean)
        events.add("unenroll", name=clean)
        return {"ok": True, "removed": clean, "gallery": gallery.public()}

    def allow_handler(name: str, allow: bool) -> dict:
        clean = name.strip()
        if not clean:
            raise ValueError("Name is required")
        updated = gallery.set_allow(clean, bool(allow))
        if not updated:
            raise ValueError(f"Unknown person: {clean}")
        events.add("gallery_allow", name=clean, allow=bool(allow))
        return {"ok": True, "name": clean, "allow": bool(allow), "gallery": gallery.public()}

    def sync_handler(payload: dict) -> dict:
        """Reload the gallery from Rekognition (e.g. faces added with the AWS CLI)."""
        remote_faces = recognizer.list_enrolled_faces()
        gallery.sync_rekognition_faces(remote_faces, default_allow=True)
        return {"ok": True, "gallery": gallery.public(), "aws_faces": len(remote_faces)}

    def rename_handler(payload: dict) -> dict:
        old = str(payload.get("name") or "").strip()
        new = str(payload.get("new_name") or "").strip()
        entry = gallery.get(old)
        if entry is None:
            raise ValueError(f"Unknown person: {old}")
        image = payload.get("image_base64") or payload.get("image")
        image_bytes = _decode_image_bytes(str(image)) if image else None
        new_ids = None
        try:
            new_ids = recognizer.relabel_faces(entry.face_ids, new, image_bytes)
        except ValueError as exc:
            if image_bytes:
                raise                      # the supplied photo was not usable
            # Faces created with the AWS CLI have no cached photo: keep the old
            # Rekognition label and just change the name shown in the UI.
            log(f"gallery: label kept in Rekognition ({exc})")
        renamed = gallery.rename(old, new, face_ids=new_ids)
        events.add("gallery_rename", name=new, old=old, aws_relabelled=bool(new_ids))
        return {
            "ok": True, "name": renamed.name, "old": old,
            "aws_relabelled": bool(new_ids), "gallery": gallery.public(),
        }

    def status() -> dict:
        now = time.time()
        faces, inference_ms, recognition_fps, last_error = live.snapshot()
        last_frame_age = (
            round(now - camera.last_frame_time, 2) if camera.last_frame_time else None
        )
        return {
            "ok": True,
            "title": cfg.web.title,
            "uptime_s": round(now - started_at, 1),
            "camera": {
                "connected": camera.connected,
                "url": redact_url(cfg.camera.url),
                "width": camera.width,
                "height": camera.height,
                "fps": round(camera.fps, 1),
                "frames": camera.frames,
                "last_frame_age_s": last_frame_age,
                "error": camera.error,
            },
            "model": {
                "name": cfg.recognition.model,
                "threshold": cfg.recognition.threshold,
                "det_size": cfg.recognition.det_size,
                "load_s": round(recognizer.load_s, 1),
            },
            "recognition": {
                "fps": round(recognition_fps, 1),
                "inference_ms": round(inference_ms, 1),
                "faces": [face.to_dict() for face in faces],
                "error": last_error,
            },
            "stream": {
                "fps": round(stream_stats["fps"], 1),
                "frames": stream_stats["frames"],
            },
            "garage": garage.status() if garage is not None else _garage_disabled_status(cfg.garage),
            "gallery": gallery.public(),
            "events": events.recent(15),
        }

    try:
        web = WebServer(
            cfg.web,
            hub,
            status,
            cfg.web_dir,
            logger=log,
            enroll_handler=enroll_handler,
            remove_handler=remove_handler,
            allow_handler=allow_handler,
            rename_handler=rename_handler,
            sync_handler=sync_handler,
        )
    except OSError as exc:
        raise SystemExit(
            f"Cannot start the web page on {cfg.web.host}:{cfg.web.port}: {exc}. "
            "Change web.port in config.json."
        ) from exc
    web.start()
    log(f"open the live page: {web.url}")

    gate = GarageGate(cfg.garage, events)
    worker = RecognitionWorker(
        cfg.recognition,
        camera,
        recognizer,
        gallery,
        live,
        events,
        gate,
        garage,
        logger=log,
    )
    worker.start()
    last_camera_connected = False
    last_frame = None
    window_ok = window
    pub_mark = time.perf_counter()
    pub_count = 0
    stream_interval = 1.0 / max(0.5, float(cfg.web.stream_fps))

    log("ready - Ctrl+C to stop")

    try:
        while True:
            frame = camera.read()
            if frame is None:
                if window_ok:
                    try:
                        key = cv2.waitKey(1) & 0xFF
                        if key in (27, ord("q")):
                            break
                    except cv2.error:
                        window_ok = False
                time.sleep(0.02)
                continue

            if frame is last_frame:
                time.sleep(0.002)
                continue
            last_frame = frame
            frame_started = time.perf_counter()

            if camera.connected != last_camera_connected:
                last_camera_connected = camera.connected
                events.add("camera", connected=camera.connected, error=camera.error)
                if camera.connected:
                    log("camera: receiving frames")
                else:
                    log(f"camera: lost ({camera.error})")

            faces, inference_ms, recognition_fps, _ = live.snapshot()

            garage_status = (
                garage.status() if garage is not None else _garage_disabled_status(cfg.garage)
            )
            if not garage_status["enabled"]:
                garage_label = "GARAGE OFF"
            elif garage_status["connected"]:
                garage_label = "GARAGE ARMED"
            else:
                garage_label = "GARAGE MQTT..."
            if garage_status.get("last_open"):
                garage_label = f"OPEN {garage_status['last_open']}"

            annotated = draw_overlay(
                frame.image,
                faces,
                camera_fps=camera.fps,
                recognition_fps=recognition_fps,
                inference_ms=inference_ms,
                garage_label=garage_label,
                garage_ok=bool(garage_status["enabled"] and garage_status["connected"]),
                title=cfg.web.title,
            )
            ok, buffer = cv2.imencode(
                ".jpg",
                annotated,
                [int(cv2.IMWRITE_JPEG_QUALITY), int(cfg.web.jpeg_quality)],
            )
            if ok:
                hub.publish(buffer.tobytes())
                pub_count += 1
                stream_stats["frames"] += 1
                pub_now = time.perf_counter()
                if pub_now - pub_mark >= 1.0:
                    stream_stats["fps"] = pub_count / (pub_now - pub_mark)
                    pub_mark = pub_now
                    pub_count = 0

            if window_ok:
                try:
                    cv2.imshow("FaceCam", annotated)
                    key = cv2.waitKey(1) & 0xFF
                    if key in (27, ord("q")):
                        break
                except cv2.error as exc:
                    window_ok = False
                    log(f"window: disabled ({exc})")

            sleep_until(frame_started + stream_interval)

    except KeyboardInterrupt:
        log("stopping")
    finally:
        worker.stop()
        camera.stop()
        web.stop()
        if garage is not None:
            garage.close()
        cv2.destroyAllWindows()

    return 0