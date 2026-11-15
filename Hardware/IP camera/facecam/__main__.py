"""``python -m facecam`` - run the live camera + recognition service."""

from __future__ import annotations

import argparse

from .config import load_config
from .service import run


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="facecam",
        description="Local face-recognition camera for the smart-home garage.",
    )
    parser.add_argument("--config", help="Path to config.json (default: next to this folder)")
    parser.add_argument("--url", help="Override camera.url")
    parser.add_argument("--port", type=int, help="Override web.port")
    parser.add_argument("--model", help="Override recognition.model (buffalo_s / buffalo_l)")
    parser.add_argument("--threshold", type=float, help="Override recognition.threshold")
    parser.add_argument(
        "--garage",
        dest="garage",
        action="store_true",
        help="Arm the garage MQTT trigger (overrides garage.enabled)",
    )
    parser.add_argument(
        "--no-garage",
        dest="garage",
        action="store_false",
        help="Force recognition-only mode",
    )
    parser.set_defaults(garage=None)
    parser.add_argument("--prefix", help="Override garage.prefix (use a private topic when testing)")
    parser.add_argument(
        "--auto-close",
        dest="auto_close",
        action="store_true",
        default=None,
        help="Close the garage once the allowed person has left the frame (default: on, see garage.auto_close)",
    )
    parser.add_argument(
        "--no-auto-close",
        dest="auto_close",
        action="store_false",
        help="Never close the garage automatically",
    )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="Also print every recognised face (default: only who is present, and changes)",
    )
    parser.add_argument(
        "--window",
        action="store_true",
        help="Also show an OpenCV window (terminal + web page work without it)",
    )
    args = parser.parse_args()

    cfg = load_config(args.config)
    if args.url:
        cfg.camera.url = args.url
    if args.port:
        cfg.web.port = args.port
    if args.model:
        cfg.recognition.model = args.model
    if args.threshold is not None:
        cfg.recognition.threshold = args.threshold
    if args.garage is not None:
        cfg.garage.enabled = args.garage
    if args.prefix:
        cfg.garage.prefix = args.prefix.strip().strip("/")
    if args.auto_close is not None:
        cfg.garage.auto_close = args.auto_close

    return run(cfg, window=args.window, verbose=args.verbose)


if __name__ == "__main__":
    raise SystemExit(main())
