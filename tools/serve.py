"""Local web server for the simulator (used by start.bat / start.sh).

Like `python -m http.server`, plus:
  * a larger listen backlog: the pages load ~60 ES modules in parallel and the
    default backlog of 5 makes some of them fail with "connection refused";
  * no caching, so an edited file is picked up on reload.

Usage: python tools/serve.py [port]      (serves the simulation/ folder)
"""
import functools
import http.server
import os
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    root = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'simulation')
    httpd = Server(('', port), functools.partial(Handler, directory=root))
    print(f'Smart Home IoT Simulator: http://localhost:{port}/  (dashboard: /dashboard.html, Ctrl+C to stop)')
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
