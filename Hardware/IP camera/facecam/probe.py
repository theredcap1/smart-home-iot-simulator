"""Find the MJPEG URL of a phone camera app on the local network."""

from __future__ import annotations

import argparse
import time
from pathlib import Path

from .camera import probe
from .config import ROOT, load_config

COMMON_PATHS = [
    (8080, "/video"),
    (8080, "/mjpeg"),
    (8080, "/stream"),
    (8080, "/shot.jpg"),
    (8080, "/"),
    (4747, "/video"),
    (4747, "/mjpegfeed"),
    (8000, "/video"),
    (8000, "/stream"),
    (5000, "/video"),
    (8081, "/video"),
    (81, "/stream"),
    (81, "/"),
]


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="facecam.probe",
        description="Test a camera URL, or scan common URLs for a phone's IP.",
    )
    parser.add_argument("--host", help="Phone IP, e.g. 192.168.1.50")
    parser.add_argument("--url", help="Test exactly this URL")
    parser.add_argument("--config", help="Path to config.json")
    parser.add_argument("--timeout", type=float, default=3.0, help="Per-URL timeout (seconds)")
    parser.add_argument("--all", action="store_true", help="Keep trying after the first success")
    args = parser.parse_args()

    urls: list[str] = []
    if args.url:
        urls = [args.url]
    elif args.host:
        urls = [f"http://{args.host}:{port}{path}" for port, path in COMMON_PATHS]
    else:
        cfg = load_config(args.config)
        if cfg.camera.url:
            urls = [cfg.camera.url]
        else:
            parser.error("give --host, --url, or set camera.url in config.json")

    print(f"probing {len(urls)} URL(s), timeout {args.timeout:g}s each")
    working: list[tuple[str, dict]] = []
    snapshot_dir = ROOT / "data"
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    snapshot_path: Path | None = None

    for index, url in enumerate(urls, start=1):
        print(f"[{index}/{len(urls)}] {url} ... ", end="", flush=True)
        save_path = None
        if not working:
            save_path = snapshot_dir / "probe.jpg"
        result = probe(url, timeout=args.timeout, save_path=save_path)
        if result["ok"]:
            print(f"OK {result['width']}x{result['height']} in {result['ms']} ms")
            working.append((url, result))
            if save_path is not None:
                snapshot_path = save_path
            if not args.all:
                break
        else:
            print(f"no ({result['error']})")

    print()
    if not working:
        print("No working URL found.")
        print("Check: phone and PC on the same Wi-Fi, the app's server is running,")
        print("the phone IP is correct, and Windows Firewall allows Python on private networks.")
        print("You can also pass the exact URL with --url.")
        return 1

    print("Working URL(s):")
    for url, result in working:
        print(f"  {result['width']}x{result['height']}  {url}")

    best_url = working[0][0]
    print()
    print("Put this in config.json:")
    print(f'  "url": "{best_url}"')
    if snapshot_path is not None:
        print(f"Snapshot saved to: {snapshot_path}")
    print(f"Probe finished at {time.strftime('%H:%M:%S')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
