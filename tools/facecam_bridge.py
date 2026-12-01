"""Local camera bridge: "type the camera's IP in the dashboard → it works".

Used by tools/serve.py. It never modifies the Hardware/ folder; it only *runs*
the FaceCam service that lives there (Hardware/IP camera, with its own .venv)
and passes it the camera URL on the command line:

    POST /api/camera        {"ip": "192.168.1.3"}   (or {"url": "http://…"})
        1. finds the camera's stream URL (tries the usual phone-app / ESP32-CAM
           ports and paths, keeps the first that answers with MJPEG or JPEG)
        2. (re)starts FaceCam:  .venv/python -m facecam --url <that URL>
        3. remembers the choice in .camera.local.json, so the next start.bat
           reconnects by itself
    POST /api/camera/stop   stop FaceCam and forget the camera
    GET  /api/camera        state of the bridge + FaceCam's /status.json
                            (live faces, gallery, camera fps, events)
    POST /api/camera/enroll {"name", "allow", "image_base64"?}
    POST /api/camera/faces/remove   {"name"}
    POST /api/camera/faces/allow    {"name", "allow"}
    POST /api/camera/faces/rename   {"name", "new_name", "image_base64"?}
    POST /api/camera/faces/sync     reload faces added directly in AWS

These face commands are forwarded to FaceCam, which calls AWS Rekognition.

FaceCam then serves the annotated video (face boxes + names) on
http://<this PC>:<web.port>/stream.mjpg, which the dashboard shows.
Only requests coming from this computer may start or stop anything.
"""
from __future__ import annotations

import atexit
import collections
import concurrent.futures
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FACECAM_DIR = os.path.join(REPO, 'Hardware', 'IP camera')
STATE_FILE = os.path.join(REPO, '.camera.local.json')

# Same candidates as FaceCam's own probe (phone "IP camera" apps, DroidCam, ESP32-CAM)
COMMON_PATHS = [
    (8080, '/video'), (8080, '/stream.mjpg'), (8080, '/mjpeg'), (8080, '/stream'), (8080, '/shot.jpg'), (8080, '/'),
    (4747, '/video'), (4747, '/mjpegfeed'), (8000, '/video'), (8000, '/stream'), (5000, '/video'),
    (8081, '/video'), (81, '/stream'), (81, '/'), (80, '/stream'), (80, '/'),
]
# Pages allowed to read the camera state: this computer, the Firebase Hosting site of THIS project
# (live + preview channels "smart-home-iot-simulator--<channel>.web.app") and the GitHub Pages site.
# Pinned to the project so another *.web.app site cannot read who is in front of your camera.
ORIGIN_RE = re.compile(
    r'^(http://(localhost|127\.\d+\.\d+\.\d+)(:\d+)?'
    r'|https://smart-home-iot-simulator(--[A-Za-z0-9-]+)?\.web\.app'
    r'|https://smart-home-iot-simulator\.firebaseapp\.com'
    r'|https://[A-Za-z0-9-]+\.github\.io)$')
HOST_RE = re.compile(r'^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$')


def _python() -> str:
    win = os.path.join(FACECAM_DIR, '.venv', 'Scripts', 'python.exe')
    nix = os.path.join(FACECAM_DIR, '.venv', 'bin', 'python')
    return win if os.path.exists(win) else nix


def _facecam_port() -> int:
    """web.port from FaceCam's config.json (read only)."""
    try:
        with open(os.path.join(FACECAM_DIR, 'config.json'), encoding='utf-8') as f:
            return int(json.load(f).get('web', {}).get('port', 8090))
    except (OSError, ValueError, TypeError):
        return 8090


def _looks_like_video(url: str, timeout: float) -> bool:
    """True when the URL answers with an MJPEG stream or a JPEG image."""
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'smart-home-camera-probe'})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ctype = (resp.headers.get('Content-Type') or '').lower()
            if 'multipart/x-mixed-replace' in ctype or ctype.startswith('image/jpeg'):
                return True
            head = resp.read(3)
            return head[:2] == b'\xff\xd8'       # JPEG magic, for servers with a wrong content type
    except (urllib.error.URLError, OSError, ValueError):
        return False


def find_stream(ip: str, timeout: float = 2.5) -> tuple[str | None, list[str]]:
    """Try the usual URLs for this IP (in parallel); return the first that works, in list order."""
    host, _, port = ip.partition(':')
    candidates = [f'http://{host}:{port}{p}' for _, p in COMMON_PATHS if port] if port else \
                 [f'http://{host}:{pt}{p}' for pt, p in COMMON_PATHS]
    candidates = list(dict.fromkeys(candidates))
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda u: _looks_like_video(u, timeout), candidates))
    for url, ok in zip(candidates, results):
        if ok:
            return url, candidates
    return None, candidates


class FaceCamBridge:
    def __init__(self):
        self.proc: subprocess.Popen | None = None
        self.url: str | None = None
        self.ip: str | None = None
        self.started_at: float | None = None
        self.error: str | None = None
        self.busy = False
        self.log = collections.deque(maxlen=40)
        self.lock = threading.Lock()
        self.port = _facecam_port()
        atexit.register(self.stop, False)

    # ---------- state ----------
    def installed(self) -> bool:
        return os.path.exists(_python())

    def running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def facecam_status(self) -> dict | None:
        """FaceCam's /status.json — whether this bridge started it or it was started by hand (run.bat)."""
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{self.port}/status.json', timeout=1.5) as resp:
                return json.loads(resp.read().decode('utf-8'))
        except (urllib.error.URLError, OSError, ValueError):
            return None

    def api(self, path: str, payload: dict) -> dict:
        """Forward a face/gallery command to FaceCam's local HTTP API."""
        try:
            req = urllib.request.Request(
                f'http://127.0.0.1:{self.port}{path}',
                data=json.dumps(payload).encode('utf-8'),
                headers={'Content-Type': 'application/json'},
                method='POST',
            )
            with urllib.request.urlopen(req, timeout=20) as resp:
                return json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as exc:
            try:
                return json.loads(exc.read().decode('utf-8'))
            except (ValueError, OSError):
                return {'ok': False, 'error': f'FaceCam HTTP {exc.code}'}
        except (urllib.error.URLError, OSError, ValueError) as exc:
            return {'ok': False, 'error': f'FaceCam unreachable: {exc}'}

    def faces(self) -> dict:
        """What the garage camera sees right now (tiny payload for the simulator, which polls it every second)."""
        st = self.facecam_status()
        if st is None:
            return {'ok': True, 'facecam': False, 'connected': False, 'faces': []}
        faces = [{'name': f.get('name'), 'known': bool(f.get('known')), 'allowed': bool(f.get('allowed')),
                  'similarity': f.get('similarity', 0)} for f in (st.get('recognition') or {}).get('faces', [])]
        return {'ok': True, 'facecam': True, 'connected': bool((st.get('camera') or {}).get('connected')), 'faces': faces}

    def state(self) -> dict:
        running = self.running()
        if self.proc is not None and not running and not self.error:
            self.error = 'FaceCam stopped (see the log below)'
        return {
            'bridge': True,
            'installed': self.installed(),
            'facecamDir': 'Hardware/IP camera',
            'running': running,
            'busy': self.busy,
            'ip': self.ip,
            'url': self.url,
            'facecamPort': self.port,
            'startedAt': self.started_at,
            'error': self.error,
            'log': list(self.log),
            'status': self.facecam_status(),
            'external': not running and self.facecam_status() is not None,
        }

    # ---------- actions ----------
    def connect(self, ip: str | None = None, url: str | None = None) -> dict:
        if not self.installed():
            return {'ok': False, 'error': 'FaceCam is not installed yet: run "Hardware/IP camera/setup.bat" once.'}
        if url:
            if not re.match(r'^(https?|rtsp)://', url):
                return {'ok': False, 'error': 'The camera URL must start with http://, https:// or rtsp://'}
        else:
            ip = (ip or '').strip()
            if not HOST_RE.match(ip):
                return {'ok': False, 'error': 'Enter the camera address, e.g. 192.168.1.3 (optionally :8080)'}
        with self.lock:
            if self.busy:
                return {'ok': False, 'error': 'Already connecting, please wait'}
            self.busy = True
        try:
            tried = []
            if not url:
                url, tried = find_stream(ip)
                if not url:
                    return {'ok': False, 'error': f'No camera stream found at {ip}. Is the camera app running, '
                                                  'and is the phone on the same Wi-Fi as this computer?', 'tried': tried}
            self._start(url)
            self.ip = ip or None
            self._save()
            return {'ok': True, 'url': url, 'tried': tried}
        finally:
            self.busy = False

    def _start(self, url: str) -> None:
        self.stop(False)
        env = dict(os.environ, PYTHONUNBUFFERED='1', PYTHONIOENCODING='utf-8')
        flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
        self.log.clear()
        self.proc = subprocess.Popen(
            [_python(), '-m', 'facecam', '--url', url],
            cwd=FACECAM_DIR, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding='utf-8', errors='replace', creationflags=flags)
        self.url, self.started_at, self.error = url, time.time(), None
        threading.Thread(target=self._pump, args=(self.proc,), daemon=True).start()
        print(f'camera: FaceCam started for {url} (live page http://localhost:{self.port})')

    def _pump(self, proc: subprocess.Popen) -> None:
        for line in proc.stdout:
            self.log.append(line.rstrip())

    def stop(self, forget: bool = True) -> dict:
        if self.proc is not None and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None
        if forget:
            self.url = self.ip = self.started_at = self.error = None
            try:
                os.remove(STATE_FILE)
            except OSError:
                pass
        return {'ok': True}

    # ---------- persistence ----------
    def _save(self) -> None:
        try:
            with open(STATE_FILE, 'w', encoding='utf-8') as f:
                json.dump({'ip': self.ip, 'url': self.url}, f)
        except OSError:
            pass

    def resume(self) -> None:
        """Reconnect the last camera when the server starts (in the background)."""
        try:
            with open(STATE_FILE, encoding='utf-8') as f:
                saved = json.load(f)
        except (OSError, ValueError):
            return
        if saved.get('url') and self.installed():
            print(f'camera: reconnecting the last camera ({saved.get("ip") or saved["url"]})')
            self.ip = saved.get('ip')
            threading.Thread(target=self._start, args=(saved['url'],), daemon=True).start()


def handle(handler, bridge: FaceCamBridge) -> bool:
    """Serve /api/camera* for tools/serve.py. Returns True when the request was handled."""
    path = handler.path.split('?', 1)[0]
    if not path.startswith('/api/camera'):
        return False

    # The hosted site (https) and local pages may READ the camera state (CORS). Changing anything stays local-only.
    origin = handler.headers.get('Origin') or ''
    cors = bool(ORIGIN_RE.match(origin))

    def reply(obj, status=200):
        body = json.dumps(obj).encode('utf-8')
        handler.send_response(status)
        handler.send_header('Content-Type', 'application/json')
        handler.send_header('Content-Length', str(len(body)))
        if cors and handler.command in ('GET', 'POST', 'OPTIONS'):
            handler.send_header('Access-Control-Allow-Origin', origin)
            handler.send_header('Vary', 'Origin')
            handler.send_header('Access-Control-Allow-Private-Network', 'true')
            handler.send_header('Access-Control-Allow-Methods', 'GET, POST')
            handler.send_header('Access-Control-Allow-Headers', 'Content-Type')
        handler.end_headers()
        handler.wfile.write(body)

    if handler.command == 'OPTIONS':                      # preflight (private network access)
        reply({})
        return True
    if handler.command == 'GET' and path == '/api/camera/face':
        reply(bridge.faces())
        return True
    if handler.command == 'GET' and path == '/api/camera':
        reply(bridge.state())
        return True
    if handler.command != 'POST':
        reply({'ok': False, 'error': 'method not allowed'}, 405)
        return True
    if handler.client_address[0] not in ('127.0.0.1', '::1', '::ffff:127.0.0.1'):
        reply({'ok': False, 'error': 'Only this computer can change the camera'}, 403)
        return True
    try:
        length = int(handler.headers.get('Content-Length') or 0)
        if length > 15 * 1024 * 1024:
            reply({'ok': False, 'error': 'Payload too large (max 15 MB)'}, 413)
            return True
        data = json.loads(handler.rfile.read(length) or b'{}')
    except ValueError:
        data = {}
    if path == '/api/camera':
        reply(bridge.connect(ip=data.get('ip'), url=data.get('url')))
    elif path == '/api/camera/stop':
        reply(bridge.stop())
    elif path == '/api/camera/enroll':
        reply(bridge.api('/api/enroll', data))
    elif path == '/api/camera/faces/remove':
        reply(bridge.api('/api/gallery/remove', data))
    elif path == '/api/camera/faces/allow':
        reply(bridge.api('/api/gallery/allow', data))
    elif path == '/api/camera/faces/rename':
        reply(bridge.api('/api/gallery/rename', data))
    elif path == '/api/camera/faces/sync':
        reply(bridge.api('/api/gallery/sync', data))
    else:
        reply({'ok': False, 'error': 'not found'}, 404)
    return True
