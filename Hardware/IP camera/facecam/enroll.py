"""Enroll a face from the live camera or from image files.

Examples
--------
    python -m facecam.enroll --name Houssem --allow
    python -m facecam.enroll --name Houssem --allow --images me1.jpg me2.jpg
    python -m facecam.enroll --name Intruder --deny
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import cv2
import numpy as np

from .camera import CameraWorker
from .config import load_config
from .gallery import Gallery
from .overlay import draw_enroll_overlay
from .recognizer import FaceRecognizer


def _pairwise_similarities(embeddings: list[np.ndarray]) -> list[float]:
    values: list[float] = []
    for first in range(len(embeddings)):
        for second in range(first + 1, len(embeddings)):
            values.append(float(np.dot(embeddings[first], embeddings[second])))
    return values


# What to do for each sample, so the gallery covers the poses the garage camera will see.
PROMPTS = [
    "Look straight at the camera",
    "Look straight, slight smile",
    "Turn your head a little LEFT",
    "Turn your head a little RIGHT",
    "Tilt your chin slightly UP",
    "Tilt your chin slightly DOWN",
    "Step a bit CLOSER",
    "Step a bit FARTHER back",
    "Look straight again",
    "Turn a little left, then right",
    "Look straight at the camera",
    "Look straight at the camera",
]
MIN_GOOD_SAMPLES = 8
NEAR_DUPLICATE = 0.92   # a sample this similar to the previous one adds nothing: ask for a different pose


def _quality_report(embeddings: list[np.ndarray]) -> None:
    similarities = _pairwise_similarities(embeddings)
    if not similarities:
        print("quality: only one sample; add more angles/lighting for a stable match")
        return
    mean = sum(similarities) / len(similarities)
    print(
        f"quality: {len(embeddings)} samples, pairwise similarity "
        f"min {min(similarities):.2f} / mean {mean:.2f} "
        f"(higher is better; >0.50 is good)"
    )
    if mean < 0.40:
        print("quality: WARNING - samples differ a lot. Re-enroll in even lighting, facing the camera.")
    elif mean > 0.90:
        print("quality: WARNING - samples are almost identical. Vary the pose a little (see the prompts) for a sturdier match.")
    if len(embeddings) < MIN_GOOD_SAMPLES:
        print(f"quality: only {len(embeddings)} samples (< {MIN_GOOD_SAMPLES}). Run again with --append to add more.")


def _from_images(recognizer: FaceRecognizer, paths: list[Path]) -> list[np.ndarray]:
    embeddings: list[np.ndarray] = []
    for path in paths:
        image = cv2.imread(str(path))
        if image is None:
            print(f"image: cannot read {path}")
            continue
        found = recognizer.embed_frame(image)
        if not found:
            print(f"image: no face found in {path}")
            continue
        if len(found) > 1:
            print(f"image: {len(found)} faces in {path}; using the largest")
        embeddings.append(found[0][1])
        print(f"image: {path} -> face {found[0][0].bbox.astype(int).tolist()}")
    return embeddings


def _from_camera(
    cfg,
    recognizer: FaceRecognizer,
    *,
    name: str,
    samples: int,
    timeout_s: float,
    show_window: bool,
) -> list[np.ndarray]:
    camera = CameraWorker(cfg.camera, logger=print)
    camera.start()
    print(f"camera: look at the camera; capturing {samples} samples (q = cancel)")

    embeddings: list[np.ndarray] = []
    last_detect = 0.0
    last_capture = 0.0
    found: list[tuple[object, np.ndarray]] = []
    usable = False
    reason = ""
    started = time.time()
    window_ok = show_window
    announced = -1
    skipped_duplicate = 0

    try:
        while len(embeddings) < samples and time.time() - started < timeout_s:
            frame = camera.read()
            if frame is None:
                time.sleep(0.05)
                continue

            now = time.time()
            if now - last_detect >= 0.2:
                last_detect = now
                try:
                    found = recognizer.embed_frame(frame.image)
                except Exception as exc:
                    print(f"camera: detection error: {exc}")
                    found = []
                usable, reason = False, "no face"
                if len(found) == 1:
                    quality = recognizer.assess(found[0][0], frame.image)
                    usable, reason = quality.usable, quality.reason

            prompt = PROMPTS[min(len(embeddings), len(PROMPTS) - 1)]
            if announced != len(embeddings):
                announced = len(embeddings)
                print(f"  -> {prompt}")
            hint = prompt if usable else {
                "turned": "Face the camera more",
                "blurry": "Hold still (blurry)",
                "small": "Come closer",
                "low quality": "Face the camera, better light",
            }.get(reason, prompt)

            annotated = draw_enroll_overlay(
                frame.image,
                found,
                collected=len(embeddings),
                wanted=samples,
                name=name,
                hint=hint,
                usable=usable,
            )
            if window_ok:
                try:
                    cv2.imshow("FaceCam enrollment", annotated)
                    key = cv2.waitKey(1) & 0xFF
                    if key in (27, ord("q")):
                        break
                except cv2.error as exc:
                    window_ok = False
                    print(f"window: disabled ({exc})")

            if len(found) == 1 and usable and now - last_capture >= 1.2:
                candidate = found[0][1]
                if embeddings and float(np.dot(candidate, embeddings[-1])) > NEAR_DUPLICATE:
                    skipped_duplicate += 1
                    if skipped_duplicate % 15 == 1:
                        print("     (too similar to the last sample: change your pose a little)")
                else:
                    embeddings.append(candidate)
                    last_capture = now
                    skipped_duplicate = 0
                    print(f"sample: {len(embeddings)}/{samples}")

            time.sleep(0.01)
    finally:
        camera.stop()
        cv2.destroyAllWindows()

    return embeddings


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="facecam.enroll",
        description="Enroll one person's face (allow or deny the garage).",
    )
    parser.add_argument("--name", required=True, help="Person's name / label")
    parser.add_argument("--config", help="Path to config.json")
    parser.add_argument("--url", help="Override camera.url")
    parser.add_argument("--images", nargs="+", type=Path, help="Enroll from photos instead of the camera")
    parser.add_argument("--samples", type=int, default=10, help="Live samples to capture (default 10; follow the on-screen prompts)")
    parser.add_argument("--timeout", type=float, default=120.0, help="Live capture timeout in seconds")
    parser.add_argument("--allow", dest="allow", action="store_true", default=True, help="May open the garage (default)")
    parser.add_argument("--deny", dest="allow", action="store_false", help="Recognized but never opens the garage")
    parser.add_argument("--append", action="store_true", help="Add samples instead of replacing the person")
    parser.add_argument("--no-window", dest="window", action="store_false", default=True, help="No preview window")
    args = parser.parse_args()

    cfg = load_config(args.config)
    if args.url:
        cfg.camera.url = args.url

    gallery = Gallery(cfg.gallery_path, model=cfg.recognition.model)
    if gallery.warning:
        print(f"gallery: WARNING - {gallery.warning}")

    recognizer = FaceRecognizer(cfg.recognition, gallery, logger=print)

    if args.images:
        embeddings = _from_images(recognizer, args.images)
    else:
        if not cfg.camera.url:
            print("camera: no URL configured; use --images or set camera.url in config.json")
            return 1
        embeddings = _from_camera(
            cfg,
            recognizer,
            name=args.name,
            samples=max(1, args.samples),
            timeout_s=args.timeout,
            show_window=args.window,
        )

    if not embeddings:
        print("enroll: no usable face samples; nothing saved")
        return 1

    _quality_report(embeddings)
    entry = gallery.add(
        args.name,
        embeddings,
        allow=bool(args.allow),
        replace=not args.append,
    )
    print(
        f"enroll: saved {entry.name!r} with {entry.samples} sample(s); "
        f"garage {'ALLOWED' if entry.allow else 'DENIED'}"
    )
    print(f"gallery: {gallery.summary()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
