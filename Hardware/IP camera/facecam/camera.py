"""Camera readers: phone MJPEG, RTSP/OpenCV and single-JPEG snapshots.

A background thread keeps only the newest frame, so a slow recognition step can
never build up a lagging video queue.
"""

from __future__ import annotations

import base64
import threading
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Protocol

import cv2
import numpy as np
import requests

from .config import CameraConfig


class CameraError(RuntimeError):
    pass


@dataclass
class Frame:
    image: np.ndarray
    timestamp: float


class Reader(Protocol):
    def open(self) -> None: ...
    def read(self) -> np.ndarray: ...
    def close(self) -> None: ...


def _basic_auth(username: str, password: str) -> str | None:
    if not username:
        return None
    token = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
    return f"Basic {token}"


def _split_credentials(
    url: str, username: str = "", password: str = ""
) -> tuple[str, str, str]:
    """Move ``user:pass@host`` out of the URL so it can be sent as a header."""

    parts = urllib.parse.urlsplit(url)
    if parts.username is None:
        return url, username, password

    username = urllib.parse.unquote(parts.username)
    password = urllib.parse.unquote(parts.password or "")
    host = parts.hostname or ""
    if parts.port:
        host = f"{host}:{parts.port}"
    clean = parts._replace(netloc=host)
    return urllib.parse.urlunsplit(clean), username, password


def redact_url(url: str) -> str:
    """Hide credentials before showing a URL in the terminal or web page."""

    try:
        parts = urllib.parse.urlsplit(url)
        if parts.username is None:
            return url
        host = parts.hostname or ""
        if parts.port:
            host = f"{host}:{parts.port}"
        return urllib.parse.urlunsplit(parts._replace(netloc=f"***@{host}"))
    except ValueError:
        return url


class MjpegReader:
    """Read an MJPEG HTTP stream by locating JPEG start/end markers.

    This works with the multipart streams served by phone camera apps and with
    ESP32-CAM ``/stream`` endpoints, without depending on an FFmpeg build.

    Two things keep the picture live instead of drifting behind:

    * a small thread drains the socket as fast as the phone sends, keeping only
      the **newest** complete JPEG.  Decoding never throttles the network, so a
      slow frame cannot build up a queue of stale frames (the classic MJPEG
      "the video is 5 seconds late" problem);
    * when ``max_width`` is set, a 1080p phone stream is decoded straight to half
      or quarter size (``IMREAD_REDUCED_COLOR_*``) instead of decoding the full
      frame and resizing it afterwards, which is several times cheaper.
    """

    def __init__(
        self,
        url: str,
        timeout: float = 10.0,
        username: str = "",
        password: str = "",
        max_width: int = 0,
    ):
        self.url, self.username, self.password = _split_credentials(url, username, password)
        self.timeout = timeout
        self.max_width = max(0, int(max_width or 0))
        self._response = None
        self._buffer = bytearray()
        self._reduce = 1

        self._lock = threading.Condition()
        self._latest: bytes | None = None
        self._seq = 0
        self._consumed = 0
        self._error = ""
        self._drain_stop = threading.Event()
        self._drain_thread: threading.Thread | None = None

    # -- connection ---------------------------------------------------------
    def open(self) -> None:
        headers = {
            "User-Agent": "Mozilla/5.0 (FaceCam; smart-home prototype)",
            "Accept": "multipart/x-mixed-replace, image/jpeg, */*",
            "Connection": "keep-alive",
        }
        auth = _basic_auth(self.username, self.password)
        if auth:
            headers["Authorization"] = auth
        request = urllib.request.Request(self.url, headers=headers)
        self._response = urllib.request.urlopen(request, timeout=self.timeout)

        self._buffer.clear()
        self._latest = None
        self._seq = 0
        self._consumed = 0
        self._error = ""
        self._drain_stop.clear()
        self._drain_thread = threading.Thread(
            target=self._drain, name="facecam-mjpeg", daemon=True
        )
        self._drain_thread.start()

        # Fail at open() (and therefore reconnect quickly) when the URL answers
        # but never sends a frame.
        deadline = time.monotonic() + self.timeout
        with self._lock:
            while self._latest is None and not self._error:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                self._lock.wait(remaining)
            error = self._error
        if self._latest is None:
            self.close()
            raise CameraError(f"camera stream sent no frame{': ' + error if error else ''}")

    def _set_error(self, message: str) -> None:
        with self._lock:
            self._error = message
            self._lock.notify_all()

    def _drain(self) -> None:
        """Read the socket continuously; publish only the newest complete JPEG."""

        response = self._response
        # read1() returns as soon as *some* data is available.  Plain read(n)
        # waits for n bytes, which makes small frames arrive in bursts and get
        # dropped as "stale" — and adds latency on low-bitrate streams.
        read = getattr(response, "read1", None) or response.read
        try:
            while not self._drain_stop.is_set():
                chunk = read(65536)
                if not chunk:
                    self._set_error("camera stream ended")
                    return
                self._buffer.extend(chunk)
                self._publish_newest()
        except Exception as exc:  # socket closed / timed out / reset
            if not self._drain_stop.is_set():
                self._set_error(str(exc) or exc.__class__.__name__)

    def _publish_newest(self) -> None:
        buffer = self._buffer
        end = buffer.rfind(b"\xff\xd9")
        if end < 0:
            # Not a JPEG stream (or a huge frame): do not grow forever.
            if len(buffer) > 8_000_000:
                del buffer[: len(buffer) - 4_000_000]
            return
        start = buffer.rfind(b"\xff\xd8", 0, end)
        if start < 0:
            del buffer[: end + 2]
            return
        jpeg = bytes(buffer[start : end + 2])
        del buffer[: end + 2]        # anything older is already stale
        with self._lock:
            self._latest = jpeg
            self._seq += 1
            self._lock.notify_all()

    # -- frames -------------------------------------------------------------
    def _decode(self, jpeg: bytes) -> np.ndarray | None:
        flags = cv2.IMREAD_COLOR
        if self._reduce == 2:
            flags = cv2.IMREAD_REDUCED_COLOR_2
        elif self._reduce == 4:
            flags = cv2.IMREAD_REDUCED_COLOR_4
        image = cv2.imdecode(np.frombuffer(jpeg, np.uint8), flags)
        if image is not None and self._reduce == 1 and self.max_width:
            # Learn the stream's real size once, then decode later frames
            # already reduced.
            ratio = image.shape[1] / float(self.max_width)
            if ratio >= 3.0:
                self._reduce = 4
            elif ratio >= 1.75:
                self._reduce = 2
        return image

    def read(self) -> np.ndarray:
        if self._response is None:
            raise CameraError("stream is not open")

        with self._lock:
            while self._seq == self._consumed:
                if self._error:
                    raise CameraError(self._error)
                if not self._lock.wait(self.timeout):
                    raise CameraError(self._error or "no new frame from the camera")
            jpeg = self._latest
            self._consumed = self._seq
        if jpeg is None:
            raise CameraError("no frame from the camera")

        image = self._decode(jpeg)
        if image is None:
            raise CameraError("could not decode a camera frame")
        return image

    def close(self) -> None:
        self._drain_stop.set()
        response, self._response = self._response, None
        if response is not None:
            try:
                response.close()
            except Exception:
                pass
        thread, self._drain_thread = self._drain_thread, None
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=2.0)
        with self._lock:
            self._lock.notify_all()


class OpenCvReader:
    """RTSP / RTMP / local file reader using OpenCV's FFmpeg backend."""

    def __init__(self, url: str, timeout: float = 10.0, username: str = "", password: str = ""):
        self.url, self.username, self.password = _split_credentials(url, username, password)
        self.timeout = timeout
        self._capture = None

    def _url_with_credentials(self) -> str:
        if not self.username:
            return self.url
        parts = urllib.parse.urlsplit(self.url)
        user = urllib.parse.quote(self.username, safe="")
        secret = urllib.parse.quote(self.password, safe="")
        host = parts.hostname or ""
        if parts.port:
            host = f"{host}:{parts.port}"
        return urllib.parse.urlunsplit(parts._replace(netloc=f"{user}:{secret}@{host}"))

    def open(self) -> None:
        url = self._url_with_credentials()
        capture = cv2.VideoCapture(url, cv2.CAP_FFMPEG)
        if not capture.isOpened():
            capture.release()
            capture = cv2.VideoCapture(url)
        if not capture.isOpened():
            raise CameraError(f"OpenCV could not open {redact_url(self.url)}")
        capture.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        self._capture = capture

    def read(self) -> np.ndarray:
        if self._capture is None:
            raise CameraError("capture is not open")
        ok, frame = self._capture.read()
        if not ok or frame is None:
            raise CameraError("no frame from OpenCV capture")
        return frame

    def close(self) -> None:
        if self._capture is not None:
            self._capture.release()
            self._capture = None


class SnapshotReader:
    """Poll a single-JPEG URL (for example ``/shot.jpg``)."""

    def __init__(
        self,
        url: str,
        timeout: float = 10.0,
        username: str = "",
        password: str = "",
        interval: float = 0.2,
    ):
        self.url, self.username, self.password = _split_credentials(url, username, password)
        self.timeout = timeout
        self.interval = max(0.0, interval)
        self._session = requests.Session()

    def open(self) -> None:
        # Verify the URL early so a wrong path fails at startup, not later.
        self.read()

    def read(self) -> np.ndarray:
        if self.interval:
            time.sleep(self.interval)
        auth = (self.username, self.password) if self.username else None
        response = self._session.get(
            self.url,
            timeout=self.timeout,
            auth=auth,
            headers={"User-Agent": "Mozilla/5.0 (FaceCam; smart-home prototype)"},
        )
        response.raise_for_status()
        image = cv2.imdecode(np.frombuffer(response.content, np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise CameraError("snapshot URL did not return a JPEG image")
        return image

    def close(self) -> None:
        self._session.close()


def _looks_like_snapshot(url: str) -> bool:
    lowered = url.lower()
    return any(token in lowered for token in ("shot.jpg", "snapshot", "/jpg", "image.jpg"))


def make_reader(cfg: CameraConfig) -> Reader:
    mode = cfg.mode.lower()
    if mode == "auto":
        if cfg.url.lower().startswith(("http://", "https://")):
            mode = "snapshot" if _looks_like_snapshot(cfg.url) else "mjpeg"
        else:
            mode = "opencv"

    if mode == "mjpeg":
        return MjpegReader(
            cfg.url,
            cfg.read_timeout_s,
            cfg.username,
            cfg.password,
            max_width=cfg.max_width,
        )
    if mode == "snapshot":
        return SnapshotReader(
            cfg.url,
            cfg.read_timeout_s,
            cfg.username,
            cfg.password,
            cfg.snapshot_interval_s,
        )
    if mode == "opencv":
        return OpenCvReader(cfg.url, cfg.read_timeout_s, cfg.username, cfg.password)
    raise CameraError(f"Unknown camera mode: {cfg.mode!r}")


class CameraWorker:
    """Continuously read the camera in a background thread."""

    def __init__(self, cfg: CameraConfig, logger: Callable[[str], None] = print):
        self.cfg = cfg
        self.logger = logger
        self.connected = False
        self.error = ""
        self.width = 0
        self.height = 0
        self.fps = 0.0
        self.frames = 0
        self.last_frame_time = 0.0

        self._latest: Frame | None = None
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="facecam-camera", daemon=True)

        self._fps_mark = time.time()
        self._fps_count = 0
        self._last_error_log = 0.0

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=3.0)

    def read(self, max_age: float = 2.0) -> Frame | None:
        with self._lock:
            frame = self._latest
        if frame is None:
            return None
        if max_age and time.time() - frame.timestamp > max_age:
            return None
        return frame

    def _set_error(self, message: str) -> None:
        self.error = message
        now = time.time()
        if message and now - self._last_error_log >= 5.0:
            self._last_error_log = now
            self.logger(f"camera: {message}")

    def _run(self) -> None:
        while not self._stop.is_set():
            reader: Reader | None = None
            try:
                reader = make_reader(self.cfg)
                self.logger(f"camera: connecting to {redact_url(self.cfg.url)}")
                reader.open()
                self.connected = True
                self._set_error("")
                self.logger("camera: connected")
                while not self._stop.is_set():
                    image = reader.read()
                    if image is None:
                        raise CameraError("empty frame")

                    if self.cfg.max_width and image.shape[1] > self.cfg.max_width:
                        scale = self.cfg.max_width / float(image.shape[1])
                        new_size = (self.cfg.max_width, max(1, int(round(image.shape[0] * scale))))
                        image = cv2.resize(image, new_size, interpolation=cv2.INTER_AREA)

                    now = time.time()
                    with self._lock:
                        self._latest = Frame(image, now)
                    self.width = int(image.shape[1])
                    self.height = int(image.shape[0])
                    self.frames += 1
                    self.last_frame_time = now

                    self._fps_count += 1
                    elapsed = now - self._fps_mark
                    if elapsed >= 1.0:
                        self.fps = self._fps_count / elapsed
                        self._fps_mark = now
                        self._fps_count = 0
            except Exception as exc:  # network, decode, OpenCV ...
                self.connected = False
                self._set_error(str(exc))
                self._stop.wait(max(0.2, self.cfg.reconnect_delay_s))
            finally:
                self.connected = False
                if reader is not None:
                    try:
                        reader.close()
                    except Exception:
                        pass


def probe(
    url: str,
    timeout: float = 3.0,
    mode: str = "auto",
    save_path: str | Path | None = None,
) -> dict:
    """Open one URL, read one frame and return a result dict (never raises)."""

    cfg = CameraConfig(url=url, mode=mode, read_timeout_s=timeout, max_width=0)
    reader = make_reader(cfg)
    started = time.perf_counter()
    try:
        reader.open()
        image = reader.read()
        if save_path is not None:
            try:
                cv2.imwrite(str(save_path), image)
            except Exception:
                pass
        return {
            "ok": True,
            "width": int(image.shape[1]),
            "height": int(image.shape[0]),
            "ms": round((time.perf_counter() - started) * 1000.0, 1),
            "error": "",
        }
    except Exception as exc:
        return {
            "ok": False,
            "width": 0,
            "height": 0,
            "ms": round((time.perf_counter() - started) * 1000.0, 1),
            "error": str(exc),
        }
    finally:
        try:
            reader.close()
        except Exception:
            pass
