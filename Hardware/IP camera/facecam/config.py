"""Configuration for the local face camera.

The config is a plain JSON file so it is easy to edit by hand.  Paths inside it
are resolved relative to the ``IP camera`` folder, not to the current shell.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field, fields, is_dataclass
from pathlib import Path
from typing import Any, get_type_hints

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = ROOT / "config.json"


def _resolve(value: str, base: Path = ROOT) -> Path:
    path = Path(value).expanduser()
    return path if path.is_absolute() else (base / path)


@dataclass
class CameraConfig:
    # Typical Android "IP camera" / "IP Webcam" MJPEG URL:
    #   http://192.168.1.50:8080/video
    url: str = "http://192.168.1.50:8080/video"
    # auto | mjpeg | opencv | snapshot
    mode: str = "auto"
    max_width: int = 960
    reconnect_delay_s: float = 2.0
    read_timeout_s: float = 10.0
    snapshot_interval_s: float = 0.2
    # Optional Basic-auth credentials.  They may also be part of the URL.
    username: str = ""
    password: str = ""


@dataclass
class RecognitionConfig:
    model: str = "buffalo_s"
    model_root: str = ".models"
    det_size: int = 640
    det_thresh: float = 0.6
    # Cosine similarity above which a face is considered a match.
    # 0.40-0.50 is a good starting point for ArcFace embeddings.
    threshold: float = 0.45
    min_face_px: int = 80
    # Quality gate: a face that is turned away, blurred or too small is "unusable":
    # it is neither a match nor a mismatch, so it can neither open the garage
    # nor cancel a person who is already recognised (see presence.py).
    max_yaw: float = 0.45         # |nose - eye midpoint| / eye distance (0 = frontal, ~0.5 = 45 degrees)
    min_sharpness: float = 25.0   # variance of the Laplacian of the 96x96 face crop
    min_quality: float = 0.45     # combined 0..1 score (detector confidence, pose, sharpness)
    max_faces: int = 5
    # Run recognition on every Nth camera frame (2 = about half the frame rate).
    process_every: int = 2
    ctx_id: int = -1  # -1 = CPU, 0 = first GPU (if onnxruntime-gpu is installed)


@dataclass
class GarageConfig:
    # The actual garage command is OFF by default: test recognition first,
    # then flip this to true (or start with --garage).
    enabled: bool = False
    broker: str = "broker.hivemq.com"
    port: int = 1883
    tls: bool = False
    username: str = ""
    password: str = ""
    prefix: str = "houssem/smarthome"
    command_topic: str = "garage/set"
    event_topic: str = "face/event"
    open_payload: str = "ON"
    cooldown_s: float = 30.0
    # Deprecated: the debounce is now presence.confirm_hits (kept so old config.json loads).
    confirm_frames: int = 3
    client_id: str = "facecam-garage"
    retain_command: bool = False
    # Retry a failed publish (e.g. broker offline) after this many seconds.
    retry_s: float = 5.0
    # Close the garage (publish close_payload) once the allowed person has been out
    # of the frame for close_after_s. Only closes what FaceCam opened. Closing is the
    # safe direction, so it is on by default; opening still needs the garage armed.
    auto_close: bool = True
    close_after_s: float = 10.0
    close_payload: str = "OFF"
    # The ESP32 publishes its real state (ON/OFF, retained) on <prefix>/<state_topic>
    # and a non-retained telemetry message every 60 s (proof that it is alive).
    state_topic: str = "garage"
    telemetry_topic: str = "telemetry"
    # No message from the ESP32 for this long = offline (retained state is then stale).
    esp32_timeout_s: float = 90.0
    # After a command, wait this long for the ESP32 to echo its new state.
    ack_timeout_s: float = 3.0


@dataclass
class PresenceConfig:
    """Who is in front of the camera, smoothed over time (see presence.py)."""

    # Look at this many seconds of recognition frames.
    window_s: float = 2.5
    # Usable matches of an allowed person needed in the window ...
    confirm_hits: int = 3
    # ... and at least this share of all usable frames in the window.
    min_ratio: float = 0.5
    # Mean similarity of those matches must reach this (a bit above the per-frame threshold).
    open_similarity: float = 0.50
    # Average the last N matches for the reported similarity.
    smooth_n: int = 5
    # An allowed person stays "present" this long after the last usable match.
    leave_grace_s: float = 2.0


@dataclass
class WebConfig:
    host: str = "0.0.0.0"
    port: int = 8090
    jpeg_quality: int = 80
    stream_fps: float = 12.0
    title: str = "Garage Face Camera"
    # Pages (other than this one) allowed to read /status.json and to arm/disarm
    # the garage from the browser. Exact origins only, never "*".
    allowed_origins: list[str] = field(
        default_factory=lambda: [
            "https://smart-home-iot-simulator.web.app",
            "http://localhost:8080",
            "http://127.0.0.1:8080",
        ]
    )


@dataclass
class StorageConfig:
    gallery: str = "data/gallery.json"
    events: str = "data/events.jsonl"
    events_keep: int = 200


@dataclass
class AppConfig:
    camera: CameraConfig = field(default_factory=CameraConfig)
    recognition: RecognitionConfig = field(default_factory=RecognitionConfig)
    garage: GarageConfig = field(default_factory=GarageConfig)
    presence: PresenceConfig = field(default_factory=PresenceConfig)
    web: WebConfig = field(default_factory=WebConfig)
    storage: StorageConfig = field(default_factory=StorageConfig)

    @property
    def gallery_path(self) -> Path:
        return _resolve(self.storage.gallery)

    @property
    def events_path(self) -> Path:
        return _resolve(self.storage.events)

    @property
    def model_root_path(self) -> Path:
        return _resolve(self.recognition.model_root)

    @property
    def web_dir(self) -> Path:
        return ROOT / "web"


def _from_dict(cls: type, data: dict[str, Any]) -> Any:
    """Build a dataclass from a partial dict, keeping defaults for missing keys."""

    hints = get_type_hints(cls)
    kwargs: dict[str, Any] = {}
    for item in fields(cls):
        if item.name not in data:
            continue
        value = data[item.name]
        expected = hints[item.name]
        if is_dataclass(expected):
            kwargs[item.name] = _from_dict(expected, value or {})
        else:
            kwargs[item.name] = value
    return cls(**kwargs)


def _env_bool(name: str) -> bool | None:
    raw = os.environ.get(name)
    if raw is None:
        return None
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def load_config(path: str | Path | None = None) -> AppConfig:
    """Load ``config.json`` and apply a few environment overrides.

    Environment variables (handy for a quick test):
      FACECAM_CAMERA_URL, FACECAM_GARAGE_ENABLED, FACECAM_MQTT_BROKER,
      FACECAM_WEB_PORT, FACECAM_MODEL, FACECAM_THRESHOLD
    """

    config_path = Path(path).expanduser() if path else DEFAULT_CONFIG_PATH
    data: dict[str, Any] = {}
    if config_path.is_file():
        try:
            # utf-8-sig tolerates a BOM added by Notepad on Windows.
            data = json.loads(config_path.read_text(encoding="utf-8-sig"))
        except (OSError, json.JSONDecodeError) as exc:
            raise SystemExit(f"Cannot read {config_path}: {exc}") from exc

    cfg = _from_dict(AppConfig, data or {})

    url = os.environ.get("FACECAM_CAMERA_URL")
    if url:
        cfg.camera.url = url
    broker = os.environ.get("FACECAM_MQTT_BROKER")
    if broker:
        cfg.garage.broker = broker
    model = os.environ.get("FACECAM_MODEL")
    if model:
        cfg.recognition.model = model
    threshold = os.environ.get("FACECAM_THRESHOLD")
    if threshold:
        cfg.recognition.threshold = float(threshold)
    port = os.environ.get("FACECAM_WEB_PORT")
    if port:
        cfg.web.port = int(port)
    garage = _env_bool("FACECAM_GARAGE_ENABLED")
    if garage is not None:
        cfg.garage.enabled = garage
    prefix = os.environ.get("FACECAM_GARAGE_PREFIX")
    if prefix:
        cfg.garage.prefix = prefix.strip().strip("/")
    auto_close = _env_bool("FACECAM_GARAGE_AUTO_CLOSE")
    if auto_close is not None:
        cfg.garage.auto_close = auto_close

    return cfg


def validate_for_run(cfg: AppConfig) -> None:
    """Raise a clear error before a long model download if something is wrong."""

    if not cfg.camera.url.strip():
        raise SystemExit(
            "camera.url is empty. Put the phone's MJPEG URL in config.json "
            "(for example http://192.168.1.50:8080/video)."
        )
    if cfg.camera.mode not in {"auto", "mjpeg", "opencv", "snapshot"}:
        raise SystemExit(f"camera.mode must be auto/mjpeg/opencv/snapshot, got {cfg.camera.mode!r}")
    if not 0.0 < cfg.recognition.threshold < 1.0:
        raise SystemExit("recognition.threshold must be between 0 and 1")
    if cfg.recognition.process_every < 1:
        raise SystemExit("recognition.process_every must be >= 1")
    if cfg.recognition.det_size < 160:
        raise SystemExit("recognition.det_size must be >= 160")
    if not 0 < cfg.web.port < 65536:
        raise SystemExit("web.port must be a valid TCP port")
    if cfg.garage.confirm_frames < 1:
        raise SystemExit("garage.confirm_frames must be >= 1")
    if cfg.garage.cooldown_s < 0:
        raise SystemExit("garage.cooldown_s must be >= 0")
    if cfg.garage.close_after_s < 1:
        raise SystemExit("garage.close_after_s must be >= 1")
    p = cfg.presence
    if p.window_s <= 0 or p.leave_grace_s < 0:
        raise SystemExit("presence.window_s must be > 0 and presence.leave_grace_s >= 0")
    if p.confirm_hits < 1 or p.smooth_n < 1:
        raise SystemExit("presence.confirm_hits and presence.smooth_n must be >= 1")
    if not 0.0 <= p.min_ratio <= 1.0:
        raise SystemExit("presence.min_ratio must be between 0 and 1")
    if not 0.0 < p.open_similarity < 1.0:
        raise SystemExit("presence.open_similarity must be between 0 and 1")
