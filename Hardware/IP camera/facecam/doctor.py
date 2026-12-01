"""Pre-flight checks: packages, config, model cache, gallery, ports."""

from __future__ import annotations

import argparse
import importlib
import socket
import sys
import tempfile
from pathlib import Path

from .camera import probe, redact_url
from .config import ROOT, load_config
from .gallery import Gallery

OK = "[ok]"
WARN = "[warn]"
FAIL = "[fail]"


def _check_packages() -> bool:
    modules = [
        ("cv2", "opencv-python"),
        ("numpy", "numpy"),
        ("boto3", "boto3"),
        ("paho.mqtt.client", "paho-mqtt"),
        ("requests", "requests"),
    ]
    ok = True
    for module, package in modules:
        try:
            importlib.import_module(module)
            print(f"{OK} python package: {package}")
        except Exception as exc:
            ok = False
            print(f"{FAIL} python package: {package} ({exc})")
    return ok


def _check_port(host: str, port: int) -> bool:
    bind_host = "" if host in {"0.0.0.0", "::"} else host
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind((bind_host, port))
        except OSError as exc:
            print(f"{FAIL} web port {host}:{port} is not free ({exc})")
            return False
    print(f"{OK} web port {host}:{port} is free")
    return True


def _check_writable(path: Path) -> bool:
    try:
        path.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=path, prefix=".facecam-", delete=True):
            pass
    except OSError as exc:
        print(f"{FAIL} cannot write to {path} ({exc})")
        return False
    print(f"{OK} data folder is writable: {path}")
    return True


def main() -> int:
    parser = argparse.ArgumentParser(prog="facecam.doctor", description="Check the FaceCam setup.")
    parser.add_argument("--config", help="Path to config.json")
    parser.add_argument("--camera", action="store_true", help="Also read one frame from the configured camera")
    parser.add_argument("--mqtt", action="store_true", help="Also test the MQTT broker connection")
    parser.add_argument("--download-model", action="store_true", help="Download/load the face model now")
    args = parser.parse_args()

    print(f"FaceCam doctor on Python {sys.version.split()[0]} ({sys.platform})")
    print(f"folder: {ROOT}")
    print()

    ok = True
    if sys.version_info < (3, 10):
        print(f"{FAIL} Python 3.10+ is required")
        ok = False
    else:
        print(f"{OK} Python version")

    ok = _check_packages() and ok
    print()

    cfg = load_config(args.config)
    print(f"{OK} config loaded")
    print(f"     camera: {redact_url(cfg.camera.url)} ({cfg.camera.mode})")
    print(f"     model:  {cfg.recognition.model}, threshold {cfg.recognition.threshold}")
    print(f"     garage: {'ARMED' if cfg.garage.enabled else 'disabled'} -> {cfg.garage.prefix}/{cfg.garage.command_topic}")
    print(f"     web:    http://localhost:{cfg.web.port}")
    print()

    gallery = Gallery(cfg.gallery_path, model=cfg.recognition.model)
    if gallery.warning:
        print(f"{WARN} gallery: {gallery.warning}")
    print(f"{OK} gallery: {gallery.summary()}")
    if not gallery.entries():
        print(f"{WARN} no faces enrolled yet; run: python -m facecam.enroll --name <you> --allow")
    print()

    if cfg.recognition.model == "aws-rekognition":
        print(f"{OK} model: AWS Rekognition (no local face model to download)")
    else:
        model_dir = cfg.model_root_path / "models" / cfg.recognition.model
        if model_dir.is_dir() and any(model_dir.glob("*.onnx")):
            print(f"{OK} model cache: {model_dir}")
        else:
            print(f"{WARN} model not downloaded yet; first run downloads about 125 MB")
            print(f"     cache will be: {model_dir}")

    if args.download_model:
        from .recognizer import FaceRecognizer

        print("loading model (this can take a few minutes on the first run)...")
        try:
            FaceRecognizer(cfg.recognition, gallery, logger=print)
            print(f"{OK} model loaded")
        except Exception as exc:
            print(f"{FAIL} model load failed: {exc}")
            ok = False
    print()

    ok = _check_writable(cfg.gallery_path.parent) and ok
    ok = _check_port(cfg.web.host, cfg.web.port) and ok
    print()

    if args.camera:
        if not cfg.camera.url:
            print(f"{FAIL} camera.url is empty")
            ok = False
        else:
            print(f"reading one frame from {redact_url(cfg.camera.url)} ...")
            result = probe(cfg.camera.url, timeout=cfg.camera.read_timeout_s)
            if result["ok"]:
                print(f"{OK} camera frame: {result['width']}x{result['height']} in {result['ms']} ms")
            else:
                print(f"{FAIL} camera: {result['error']}")
                ok = False
        print()

    if args.mqtt:
        from .garage import GarageController

        test_cfg = cfg.garage
        test_cfg.enabled = True
        controller = GarageController(test_cfg, logger=print)
        controller.start()
        for _ in range(50):
            if controller.client.is_connected():
                break
            import time

            time.sleep(0.1)
        if controller.client.is_connected():
            print(f"{OK} MQTT connected: {test_cfg.broker}:{test_cfg.port}")
        else:
            print(f"{FAIL} MQTT not connected: {controller.last_error or 'timeout'}")
            ok = False
        controller.close()
        print()

    print("RESULT:", "ready" if ok else "fix the [fail] items above")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
