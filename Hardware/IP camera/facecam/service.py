"""Main service: camera -> recognition -> presence -> overlay -> web page -> garage."""

from __future__ import annotations

import threading
import time
import warnings
from datetime import datetime

import cv2

from .camera import CameraWorker, redact_url
from .config import AppConfig, GarageConfig, validate_for_run
from .events import EventLog
from .garage import GarageController
from .gallery import Gallery
from .overlay import draw_overlay
from .presence import ALLOWED, PresenceState, PresenceTracker
from .recognizer import FaceResult, FaceRecognizer
from .web import FrameHub, WebServer

# insightface still calls a scikit-image API that is deprecated; harmless, but it
# prints a multi-line warning in the middle of the log.
warnings.filterwarnings("ignore", category=FutureWarning, module=r"insightface\..*")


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
        if not face.usable:
            parts.append(f"({face.reason or 'unusable'}) {face.similarity:.2f}")
        elif face.known and face.allowed:
            parts.append(f"{face.name} {face.similarity:.2f} ALLOW")
        elif face.known:
            parts.append(f"{face.name} {face.similarity:.2f} DENY")
        else:
            parts.append(f"Unknown {face.similarity:.2f}")
    return " | ".join(parts)


def presence_summary(p: PresenceState) -> str:
    if p.state == "allowed":
        return f"presence: ALLOWED {p.name} (similarity {p.similarity:.2f})"
    if p.state == "denied":
        return f"presence: DENIED {p.name} (similarity {p.similarity:.2f}) - never opens"
    if p.state == "unknown":
        return f"presence: unknown person (best similarity {p.similarity:.2f}) - never opens"
    if p.state == "looking":
        return "presence: a face is in view but not usable (turned away / blurred / too far)"
    return "presence: nobody in view"


class GarageGate:
    """Turns the smoothed presence into garage commands: open once, close when they are gone."""

    def __init__(self, cfg: GarageConfig, events: EventLog):
        self.cfg = cfg
        self.events = events
        self.last_open = 0.0
        self.last_attempt = 0.0
        self.last_disabled_log = 0.0
        # auto-close bookkeeping: only a door that FaceCam opened is ever closed by it
        self.opened_by_face = False
        self.last_allowed_seen = 0.0
        self.last_close_attempt = 0.0
        self.last_who = ("", 0.0)

    def check_close(self, now: float, garage: GarageController | None) -> None:
        """Close the garage once the allowed person has been gone for close_after_s.

        Called on every loop turn (also while the camera is down), so a lost
        camera never leaves a door that FaceCam opened standing open.
        """

        if not self.opened_by_face or garage is None or not self.cfg.auto_close:
            return
        if garage.door_state == "closed" and now - self.last_open > 3.0:
            self.opened_by_face = False      # someone/something already closed it
            return
        if now - self.last_allowed_seen < self.cfg.close_after_s:
            return
        if now - self.last_close_attempt < self.cfg.retry_s:
            return
        self.last_close_attempt = now
        name, similarity = self.last_who
        sent, message = garage.close_door(name, similarity)
        if sent:
            self.opened_by_face = False
            log(f"garage: CLOSE sent ({name} gone for {self.cfg.close_after_s:.0f}s)")
            self.events.add("garage_close", name=name, topic=garage.command_topic)
        else:
            log(f"garage: close failed: {message}")
            self.events.add("garage_error", name=name, error=f"close: {message}")

    def update(self, presence: PresenceState, now: float, garage: GarageController | None) -> None:
        if presence.state == ALLOWED and presence.name:
            self.last_allowed_seen = presence.last_allowed_at or now
            self.last_who = (presence.name, presence.similarity)
        self.check_close(now, garage)
        if presence.state != ALLOWED or not presence.name:
            return

        name, similarity = presence.name, presence.similarity
        if garage is None or not garage.enabled:
            if now - self.last_disabled_log < max(10.0, self.cfg.cooldown_s):
                return
            self.last_disabled_log = now
            log(
                f"garage: DISARMED - would open for {name} "
                f"({similarity:.2f}); press Arm on the dashboard (or run with --garage)"
            )
            self.events.add("garage_would_open", name=name, similarity=round(similarity, 3))
            return

        if now - self.last_open < self.cfg.cooldown_s:
            return
        if now - self.last_attempt < self.cfg.retry_s:
            return
        self.last_attempt = now

        sent, message = garage.open(name, similarity)
        if sent:
            self.last_open = now
            self.opened_by_face = True
            log(f"garage: OPEN sent for {name} ({similarity:.2f})")
            self.events.add("garage_open", name=name, similarity=round(similarity, 3), topic=garage.command_topic)
        else:
            log(f"garage: open failed for {name}: {message}")
            self.events.add("garage_error", name=name, similarity=round(similarity, 3), error=message)


def run(cfg: AppConfig, *, window: bool = False, verbose: bool = False) -> int:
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
    else:
        thin = [e.name for e in gallery.entries() if e.samples < 8]
        if thin:
            log(
                f"gallery: {', '.join(thin)} has fewer than 8 samples - recognition will be shaky; "
                "re-enroll with enroll.bat (10 samples, turn your head a little)"
            )

    recognizer = FaceRecognizer(cfg.recognition, gallery, logger=log)

    events = EventLog(cfg.events_path, keep=cfg.storage.events_keep)
    camera = CameraWorker(cfg.camera, logger=log)
    camera.start()

    live = LiveState()
    hub = FrameHub()
    presence = PresenceTracker(cfg.presence)
    # Always created so the web page can arm it later; it only connects to MQTT
    # (and may only publish) once armed. Starts armed only if garage.enabled.
    garage = GarageController(cfg.garage, logger=log)
    garage.event_sink = events.add
    if garage.armed:
        garage.start()
    else:
        log("garage: DISARMED (safe default; recognition and preview still work)")
    log(
        f"garage: auto-close {'ON, ' + format(cfg.garage.close_after_s, '.0f') + ' s after the last allowed face' if cfg.garage.auto_close else 'OFF'}"
    )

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
            "server_time": now,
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
            # the stable answer ("who is in front of the camera"): use this, not the raw faces
            "presence": presence.snapshot(now).to_dict(now),
            "garage": garage.status(),
            "gallery": gallery.public(),
            "events": events.recent(15),
        }

    def set_armed(armed: bool) -> dict:
        if armed:
            garage.arm()
        else:
            garage.disarm()
        events.add("garage_armed" if armed else "garage_disarmed")
        return garage.status()

    try:
        web = WebServer(cfg.web, hub, status, cfg.web_dir, logger=log, set_armed=set_armed)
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
    last_stats = time.time()
    stats = {"frames": 0, "usable": 0, "allowed": 0}
    last_presence = presence.snapshot(time.time())
    last_camera_connected = False
    process_counter = 0
    recog_mark = time.time()
    recog_count = 0
    window_ok = window

    def on_presence(now: float, current: PresenceState) -> None:
        """Log and record presence changes (not every frame)."""

        nonlocal last_presence
        if current.state != last_presence.state or (
            current.state == ALLOWED and current.name != last_presence.name
        ):
            log(presence_summary(current))
            events.add(
                "presence",
                state=current.state,
                name=current.name,
                similarity=round(current.similarity, 3),
            )
        last_presence = current

    log("ready - Ctrl+C to stop")

    try:
        while True:
            frame = camera.read()
            if frame is None:
                now = time.time()
                # No picture (camera lost / stalled): nobody is "present" any more, and a
                # door FaceCam opened must still close.
                if last_results:
                    last_results = []
                    live.update([], 0.0)
                current = presence.update([], now)
                on_presence(now, current)
                gate.update(current, now, garage)
                if window_ok:
                    try:
                        key = cv2.waitKey(1) & 0xFF
                        if key in (27, ord("q")):
                            break
                    except cv2.error:
                        window_ok = False
                time.sleep(0.05)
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

                current = presence.update(last_results, now)
                on_presence(now, current)
                gate.update(current, now, garage)
                gallery.reload_if_changed()

                if last_results:
                    stats["frames"] += 1
                    stats["usable"] += sum(1 for face in last_results if face.usable)
                    stats["allowed"] += sum(1 for face in last_results if face.usable and face.known and face.allowed)

                if verbose:
                    label = face_summary(last_results)
                    if label != last_label and last_results:
                        log(label)
                        last_label = label
                if now - last_stats >= 15.0:
                    if stats["frames"]:
                        log(
                            f"stats: {stats['frames']} frames with a face, {stats['usable']} usable, "
                            f"{stats['allowed']} matched an allowed person"
                        )
                    last_stats = now
                    stats = {"frames": 0, "usable": 0, "allowed": 0}

            garage_status = garage.status()
            if not garage_status["enabled"]:
                garage_label = "GARAGE OFF"
            elif garage_status["connected"]:
                garage_label = "GARAGE ARMED"
            else:
                garage_label = "GARAGE MQTT..."
            if garage_status.get("last_open"):
                garage_label = f"OPEN {garage_status['last_open']}"
            if garage_status["enabled"] and garage_status.get("esp32") == "offline":
                garage_label += " (ESP32 OFFLINE)"

            annotated = draw_overlay(
                frame.image,
                last_results,
                camera_fps=camera.fps,
                recognition_fps=live.recognition_fps,
                inference_ms=last_inference,
                garage_label=garage_label,
                garage_ok=bool(
                    garage_status["enabled"]
                    and garage_status["connected"]
                    and garage_status.get("esp32") != "offline"
                ),
                title=cfg.web.title,
                presence=last_presence,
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
        garage.close()
        cv2.destroyAllWindows()

    return 0
