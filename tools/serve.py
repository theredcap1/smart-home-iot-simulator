"""Local web server for the simulator (used by start.bat / start.sh).

Like `python -m http.server`, plus:
  * a larger listen backlog: the pages load ~60 ES modules in parallel and the
    default backlog of 5 makes some of them fail with "connection refused";
  * no caching, so an edited file is picked up on reload;
  * the camera bridge (/api/camera, see facecam_bridge.py): type your camera's
    IP in the dashboard and it starts the FaceCam face-recognition service.

Usage: python tools/serve.py [port]      (serves the simulation/ folder)
"""
import functools
import http.server
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # also works with python -I
from facecam_bridge import FaceCamBridge, handle as handle_camera  # noqa: E402

BRIDGE = FaceCamBridge()


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if not handle_camera(self, BRIDGE):
            super().do_GET()

    def do_OPTIONS(self):
        if not handle_camera(self, BRIDGE):
            self.send_error(404)

    def do_POST(self):
        if not handle_camera(self, BRIDGE):
            self.send_error(404)

    def log_message(self, fmt, *args):
        if not self.path.startswith('/api/camera'):     # the dashboard polls it every few seconds
            super().log_message(fmt, *args)


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    root = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'simulation')
    httpd = Server(('', port), functools.partial(Handler, directory=root))
    print(f'Smart Home IoT Simulator: http://localhost:{port}/  (dashboard: /dashboard.html, Ctrl+C to stop)')
    BRIDGE.resume()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        BRIDGE.stop(False)


if __name__ == '__main__':
    main()
