"""Main service: camera -> recognition -> overlay -> web page -> garage."""

from __future__ import annotations

import threading
import time
from datetime import datetime

import cv2

from .camera import CameraWorker, redact_url
from .config import AppConfig, GarageConfig, validate_for_run
from .events import EventLog
from .garage import GarageController
from .gallery import Gallery
from .overlay import draw_overlay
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


def run(cfg: AppConfig, *, window: bool = False) -> int:
    validate_for_run(cfg)

    log("FaceCam starting")
    log(f"camera: {redact_url(cfg.camera.url)} ({cfg.camera.mode})")
    log(f"model: {cfg.recognition.model}, threshold {cfg.recognition.threshold}")

    gallery = Gallery(cfg.gallery_path, model=cfg.recognition.model)
    if gallery.warning:
        log(f"gallery: WARNING - {gallery.warning}")
    log(f"gallery: {gallery.summary()}")
    if not gallery.entries():
        log("gallery: no faces yet - run enroll.bat --name <you> --allow")

    recognizer = FaceRecognizer(cfg.recognition, gallery, logger=log)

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
            "garage": garage.status() if garage is not None else _garage_disabled_status(cfg.garage),
            "gallery": gallery.public(),
            "events": events.recent(15),
        }

    try:
        web = WebServer(cfg.web, hub, status, cfg.web_dir, logger=log)
    except OSError as exc:
        raise SystemExit(
            f"Cannot start the web page on {cfg.web.host}:{cfg.web.port}: {exc}. "
            "Change web.port in config.json."
        ) from exc
    web.start()
    log(f"open the live page: {web.url}")

    gate = GarageGate(cfg.garage, events)
    last_results: list[FaceResult] = []
    last_inference = 0.0
    last_label = ""
    last_log = 0.0
    last_camera_connected = False
    process_counter = 0
    recog_mark = time.time()
    recog_count = 0
    window_ok = window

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

            if camera.connected != last_camera_connected:
                last_camera_connected = camera.connected
                events.add("camera", connected=camera.connected, error=camera.error)
                if camera.connected:
                    log("camera: receiving frames")
                else:
                    log(f"camera: lost ({camera.error})")

            process_counter += 1
            if process_counter % max(1, cfg.recognition.process_every) == 0:
                now = time.time()
                try:
                    analysis = recognizer.analyze(frame.image)
                    last_results = analysis.faces
                    last_inference = analysis.inference_ms
                    live.update(last_results, last_inference)
                    live.last_error = ""
                except Exception as exc:
                    last_results = []
                    last_inference = 0.0
                    live.update([], 0.0)
                    live.last_error = str(exc)
                    if now - last_log > 2.0:
                        log(f"recognition: error: {exc}")
                        last_log = now

                recog_count += 1
                elapsed = now - recog_mark
                if elapsed >= 1.0:
                    live.recognition_fps = recog_count / elapsed
                    recog_mark = now
                    recog_count = 0

                gate.update(last_results, now, garage)
                gallery.reload_if_changed()

                label = face_summary(last_results)
                if (label != last_label and last_results) or now - last_log > 5.0:
                    log(label)
                    last_label = label
                    last_log = now
                    if last_results:
                        events.add(
                            "face",
                            label=label,
                            faces=[face.to_dict() for face in last_results],
                        )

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
                last_results,
                camera_fps=camera.fps,
                recognition_fps=live.recognition_fps,
                inference_ms=last_inference,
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

            if window_ok:
                try:
                    cv2.imshow("FaceCam", annotated)
                    key = cv2.waitKey(1) & 0xFF
                    if key in (27, ord("q")):
                        break
                except cv2.error as exc:
                    window_ok = False
                    log(f"window: disabled ({exc})")

    except KeyboardInterrupt:
        log("stopping")
    finally:
        camera.stop()
        web.stop()
        if garage is not None:
            garage.close()
        cv2.destroyAllWindows()

    return 0
