# """Tiny local web server: annotated MJPEG stream + JSON status page."""

# from __future__ import annotations

# import json
# import mimetypes
# import threading
# import time
# from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
# from pathlib import Path
# from typing import Callable
# from urllib.parse import urlsplit

# from .config import WebConfig

# BOUNDARY = "facecamframe"


# class FrameHub:
#     """One producer (recognition loop), many MJPEG consumers (browsers)."""

#     def __init__(self):
#         self._condition = threading.Condition()
#         self._jpeg: bytes | None = None
#         self._seq = 0

#     def publish(self, jpeg: bytes) -> None:
#         with self._condition:
#             self._jpeg = jpeg
#             self._seq += 1
#             self._condition.notify_all()

#     def latest(self) -> bytes | None:
#         with self._condition:
#             return self._jpeg

#     def wait_for(self, last_seq: int, timeout: float = 2.0) -> tuple[int, bytes | None]:
#         with self._condition:
#             if self._seq == last_seq:
#                 self._condition.wait(timeout)
#             return self._seq, self._jpeg


# def _json_bytes(value: object) -> bytes:
#     return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


# def _make_handler(
#     hub: FrameHub,
#     status_provider: Callable[[], dict],
#     web_dir: Path,
#     logger: Callable[[str], None],
# ):
#     root = web_dir.resolve()

#     class Handler(BaseHTTPRequestHandler):
#         server_version = "FaceCam/0.1"

#         def log_message(self, fmt: str, *args) -> None:  # noqa: A003
#             # Keep the terminal clean; real errors are logged by the caller.
#             return

#         def _send_bytes(self, body: bytes, content_type: str, status: int = 200) -> None:
#             self.send_response(status)
#             self.send_header("Content-Type", content_type)
#             self.send_header("Content-Length", str(len(body)))
#             self.send_header("Cache-Control", "no-store, max-age=0")
#             self.end_headers()
#             try:
#                 self.wfile.write(body)
#             except (BrokenPipeError, ConnectionResetError):
#                 pass

#         def _send_json(self, value: object, status: int = 200) -> None:
#             self._send_bytes(_json_bytes(value), "application/json; charset=utf-8", status)

#         def _static(self, relative: str) -> bool:
#             try:
#                 candidate = (root / relative).resolve()
#             except (OSError, RuntimeError):
#                 return False
#             if candidate != root and root not in candidate.parents:
#                 return False
#             if not candidate.is_file():
#                 return False
#             content_type = mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
#             try:
#                 body = candidate.read_bytes()
#             except OSError:
#                 return False
#             self._send_bytes(body, content_type)
#             return True

#         def do_GET(self) -> None:  # noqa: N802
#             path = urlsplit(self.path).path

#             if path in {"/", "/index.html"}:
#                 if self._static("index.html"):
#                     return
#                 self._send_bytes(b"web/index.html is missing", "text/plain; charset=utf-8", 500)
#                 return

#             if path == "/status.json":
#                 try:
#                     self._send_json(status_provider())
#                 except Exception as exc:
#                     self._send_json({"ok": False, "error": str(exc)}, 500)
#                 return

#             if path == "/healthz":
#                 self._send_json({"ok": True, "ts": time.time()})
#                 return

#             if path == "/snapshot.jpg":
#                 jpeg = hub.latest()
#                 if jpeg is None:
#                     self._send_bytes(b"no frame yet", "text/plain; charset=utf-8", 503)
#                 else:
#                     self._send_bytes(jpeg, "image/jpeg")
#                 return

#             if path == "/stream.mjpg":
#                 self._stream()
#                 return

#             if path in {"/app.js", "/style.css", "/favicon.svg"}:
#                 if self._static(path.lstrip("/")):
#                     return
#                 self._send_bytes(b"not found", "text/plain; charset=utf-8", 404)
#                 return

#             self._send_bytes(b"not found", "text/plain; charset=utf-8", 404)

#         def _stream(self) -> None:
#             self.send_response(200)
#             self.send_header("Age", "0")
#             self.send_header("Cache-Control", "no-cache, private")
#             self.send_header("Pragma", "no-cache")
#             self.send_header("Content-Type", f"multipart/x-mixed-replace; boundary={BOUNDARY}")
#             self.end_headers()

#             last_seq = 0
#             try:
#                 while True:
#                     seq, jpeg = hub.wait_for(last_seq, timeout=2.0)
#                     if jpeg is None:
#                         continue
#                     if seq == last_seq:
#                         continue
#                     last_seq = seq
#                     header = (
#                         f"--{BOUNDARY}\r\n"
#                         "Content-Type: image/jpeg\r\n"
#                         f"Content-Length: {len(jpeg)}\r\n\r\n"
#                     ).encode("ascii")
#                     self.wfile.write(header)
#                     self.wfile.write(jpeg)
#                     self.wfile.write(b"\r\n")
#             except (BrokenPipeError, ConnectionResetError, TimeoutError):
#                 return
#             except Exception as exc:
#                 logger(f"web: stream closed: {exc}")

#     return Handler


# class WebServer:
#     def __init__(
#         self,
#         cfg: WebConfig,
#         hub: FrameHub,
#         status_provider: Callable[[], dict],
#         web_dir: Path,
#         logger: Callable[[str], None] = print,
#     ):
#         self.cfg = cfg
#         self.logger = logger
#         self.httpd = ThreadingHTTPServer(
#             (cfg.host, cfg.port),
#             _make_handler(hub, status_provider, web_dir, logger),
#         )
#         self.httpd.daemon_threads = True
#         self.port = int(self.httpd.server_address[1])
#         self._thread = threading.Thread(target=self.httpd.serve_forever, name="facecam-web", daemon=True)

#     @property
#     def url(self) -> str:
#         host = "localhost" if self.cfg.host in {"0.0.0.0", "::"} else self.cfg.host
#         return f"http://{host}:{self.port}"

#     def start(self) -> None:
#         self._thread.start()
#         self.logger(f"web: {self.url}")

#     def stop(self) -> None:
#         try:
#             self.httpd.shutdown()
#         finally:
#             self.httpd.server_close()
"""Tiny local web server: annotated MJPEG stream + JSON status + live face enrollment."""

from __future__ import annotations

import json
import mimetypes
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import urlsplit

from .config import WebConfig

BOUNDARY = "facecamframe"


class FrameHub:
    """One producer (recognition loop), many MJPEG consumers (browsers)."""

    def __init__(self):
        self._condition = threading.Condition()
        self._jpeg: bytes | None = None
        self._seq = 0

    def publish(self, jpeg: bytes) -> None:
        with self._condition:
            self._jpeg = jpeg
            self._seq += 1
            self._condition.notify_all()

    def latest(self) -> bytes | None:
        with self._condition:
            return self._jpeg

    def wait_for(self, last_seq: int, timeout: float = 2.0) -> tuple[int, bytes | None]:
        with self._condition:
            if self._seq == last_seq:
                self._condition.wait(timeout)
            return self._seq, self._jpeg


def _json_bytes(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _make_handler(
    hub: FrameHub,
    status_provider: Callable[[], dict],
    web_dir: Path,
    logger: Callable[[str], None],
    enroll_handler: Optional[Callable[[dict], dict]] = None,
    remove_handler: Optional[Callable[[str], dict]] = None,
    allow_handler: Optional[Callable[[str, bool], dict]] = None,
    rename_handler: Optional[Callable[[dict], dict]] = None,
    sync_handler: Optional[Callable[[dict], dict]] = None,
):
    root = web_dir.resolve()

    class Handler(BaseHTTPRequestHandler):
        server_version = "FaceCam/0.1"

        def log_message(self, fmt: str, *args) -> None:  # noqa: A003
            return

        def _send_cors_headers(self) -> None:
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

        def _send_bytes(self, body: bytes, content_type: str, status: int = 200) -> None:
            self.send_response(status)
            self._send_cors_headers()
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store, max-age=0")
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def _send_json(self, value: object, status: int = 200) -> None:
            self._send_bytes(_json_bytes(value), "application/json; charset=utf-8", status)

        def _read_json(self) -> dict:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0:
                return {}
            if length > 15 * 1024 * 1024:
                raise ValueError("Payload too large (max 15 MB)")
            raw = self.rfile.read(length)
            if not raw:
                return {}
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError("Expected a JSON object")
            return data

        def _static(self, relative: str) -> bool:
            try:
                candidate = (root / relative).resolve()
            except (OSError, RuntimeError):
                return False
            if candidate != root and root not in candidate.parents:
                return False
            if not candidate.is_file():
                return False
            content_type = mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
            try:
                body = candidate.read_bytes()
            except OSError:
                return False
            self._send_bytes(body, content_type)
            return True

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(204)
            self._send_cors_headers()
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            path = urlsplit(self.path).path

            if path in {"/", "/index.html"}:
                if self._static("index.html"):
                    return
                self._send_bytes(b"web/index.html is missing", "text/plain; charset=utf-8", 500)
                return

            if path == "/status.json":
                try:
                    self._send_json(status_provider())
                except Exception as exc:
                    self._send_json({"ok": False, "error": str(exc)}, 500)
                return

            if path == "/healthz":
                self._send_json({"ok": True, "ts": time.time()})
                return

            if path == "/snapshot.jpg":
                jpeg = hub.latest()
                if jpeg is None:
                    self._send_bytes(b"no frame yet", "text/plain; charset=utf-8", 503)
                else:
                    self._send_bytes(jpeg, "image/jpeg")
                return

            if path == "/stream.mjpg":
                self._stream()
                return

            if path in {"/app.js", "/style.css", "/favicon.svg"}:
                if self._static(path.lstrip("/")):
                    return
                self._send_bytes(b"not found", "text/plain; charset=utf-8", 404)
                return

            self._send_bytes(b"not found", "text/plain; charset=utf-8", 404)

        def do_POST(self) -> None:  # noqa: N802
            path = urlsplit(self.path).path

            if path == "/api/enroll":
                if enroll_handler is None:
                    self._send_json({"ok": False, "error": "Enrollment not enabled"}, 501)
                    return
                try:
                    payload = self._read_json()
                    result = enroll_handler(payload)
                    self._send_json(result, 200)
                except ValueError as exc:
                    self._send_json({"ok": False, "error": str(exc)}, 400)
                except Exception as exc:
                    logger(f"web: enroll error: {exc}")
                    self._send_json({"ok": False, "error": str(exc)}, 500)
                return

            if path == "/api/gallery/remove":
                if remove_handler is None:
                    self._send_json({"ok": False, "error": "Remove not enabled"}, 501)
                    return
                try:
                    payload = self._read_json()
                    result = remove_handler(str(payload.get("name") or ""))
                    self._send_json(result, 200)
                except ValueError as exc:
                    self._send_json({"ok": False, "error": str(exc)}, 400)
                except Exception as exc:
                    logger(f"web: remove error: {exc}")
                    self._send_json({"ok": False, "error": str(exc)}, 500)
                return

            if path == "/api/gallery/allow":
                if allow_handler is None:
                    self._send_json({"ok": False, "error": "Allow toggle not enabled"}, 501)
                    return
                try:
                    payload = self._read_json()
                    result = allow_handler(
                        str(payload.get("name") or ""),
                        bool(payload.get("allow", True)),
                    )
                    self._send_json(result, 200)
                except ValueError as exc:
                    self._send_json({"ok": False, "error": str(exc)}, 400)
                except Exception as exc:
                    logger(f"web: allow error: {exc}")
                    self._send_json({"ok": False, "error": str(exc)}, 500)
                return

            if path == "/api/gallery/sync":
                if sync_handler is None:
                    self._send_json({"ok": False, "error": "Sync not enabled"}, 501)
                    return
                try:
                    payload = self._read_json()
                    result = sync_handler(payload)
                    self._send_json(result, 200)
                except Exception as exc:
                    logger(f"web: gallery sync error: {exc}")
                    self._send_json({"ok": False, "error": str(exc)}, 500)
                return

            if path == "/api/gallery/rename":
                if rename_handler is None:
                    self._send_json({"ok": False, "error": "Rename not enabled"}, 501)
                    return
                try:
                    payload = self._read_json()
                    result = rename_handler(payload)
                    self._send_json(result, 200)
                except ValueError as exc:
                    self._send_json({"ok": False, "error": str(exc)}, 400)
                except Exception as exc:
                    logger(f"web: rename error: {exc}")
                    self._send_json({"ok": False, "error": str(exc)}, 500)
                return

            self._send_json({"ok": False, "error": "Not found"}, 404)

        def _stream(self) -> None:
            self.send_response(200)
            self._send_cors_headers()
            self.send_header("Age", "0")
            self.send_header("Cache-Control", "no-cache, private")
            self.send_header("Pragma", "no-cache")
            self.send_header("Content-Type", f"multipart/x-mixed-replace; boundary={BOUNDARY}")
            self.end_headers()

            last_seq = 0
            try:
                while True:
                    seq, jpeg = hub.wait_for(last_seq, timeout=2.0)
                    if jpeg is None:
                        continue
                    if seq == last_seq:
                        continue
                    last_seq = seq
                    header = (
                        f"--{BOUNDARY}\r\n"
                        "Content-Type: image/jpeg\r\n"
                        f"Content-Length: {len(jpeg)}\r\n\r\n"
                    ).encode("ascii")
                    self.wfile.write(header)
                    self.wfile.write(jpeg)
                    self.wfile.write(b"\r\n")
            except (BrokenPipeError, ConnectionResetError, TimeoutError):
                return
            except Exception as exc:
                logger(f"web: stream closed: {exc}")

    return Handler


class WebServer:
    def __init__(
        self,
        cfg: WebConfig,
        hub: FrameHub,
        status_provider: Callable[[], dict],
        web_dir: Path,
        logger: Callable[[str], None] = print,
        enroll_handler: Optional[Callable[[dict], dict]] = None,
        remove_handler: Optional[Callable[[str], dict]] = None,
        allow_handler: Optional[Callable[[str, bool], dict]] = None,
        rename_handler: Optional[Callable[[dict], dict]] = None,
        sync_handler: Optional[Callable[[dict], dict]] = None,
    ):
        self.cfg = cfg
        self.logger = logger
        self.httpd = ThreadingHTTPServer(
            (cfg.host, cfg.port),
            _make_handler(
                hub,
                status_provider,
                web_dir,
                logger,
                enroll_handler=enroll_handler,
                remove_handler=remove_handler,
                allow_handler=allow_handler,
                rename_handler=rename_handler,
                sync_handler=sync_handler,
            ),
        )
        self.httpd.daemon_threads = True
        self.port = int(self.httpd.server_address[1])
        self._thread = threading.Thread(target=self.httpd.serve_forever, name="facecam-web", daemon=True)

    @property
    def url(self) -> str:
        host = "localhost" if self.cfg.host in {"0.0.0.0", "::"} else self.cfg.host
        return f"http://{host}:{self.port}"

    def start(self) -> None:
        self._thread.start()
        self.logger(f"web: {self.url}")

    def stop(self) -> None:
        try:
            self.httpd.shutdown()
        finally:
            self.httpd.server_close()