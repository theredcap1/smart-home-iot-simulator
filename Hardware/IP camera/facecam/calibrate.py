"""Measure how well the camera recognises people, and suggest thresholds.

    calibrate.bat                      # stand in front of the camera for 20 s (you, enrolled)
    calibrate.bat --impostor           # then have SOMEONE ELSE do the same
    calibrate.bat --seconds 30

Prints percentiles of the similarity score for usable faces, how many frames were
rejected by the quality gate and why. After both runs it suggests `threshold`
(per frame) and `presence.open_similarity` (smoothed). Results are kept in
data/calibration.json between the two runs.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from .camera import CameraWorker
from .config import ROOT, load_config
from .gallery import Gallery
from .recognizer import FaceRecognizer

RESULT_PATH = ROOT / "data" / "calibration.json"


def percentile(values: list[float], q: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return 0.0
    position = (len(ordered) - 1) * q
    low, high = int(position), min(int(position) + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


def summarize(values: list[float]) -> dict:
    return {
        "n": len(values),
        "p5": round(percentile(values, 0.05), 3),
        "p10": round(percentile(values, 0.10), 3),
        "p25": round(percentile(values, 0.25), 3),
        "p50": round(percentile(values, 0.50), 3),
        "p75": round(percentile(values, 0.75), 3),
        "p95": round(percentile(values, 0.95), 3),
        "max": round(max(values), 3) if values else 0.0,
    }


def main() -> int:
    parser = argparse.ArgumentParser(prog="facecam.calibrate", description="Measure recognition scores and suggest thresholds.")
    parser.add_argument("--config", help="Path to config.json")
    parser.add_argument("--url", help="Override camera.url")
    parser.add_argument("--seconds", type=float, default=20.0, help="How long to measure (default 20)")
    parser.add_argument("--impostor", action="store_true", help="Measure someone who must NOT be recognised")
    args = parser.parse_args()

    cfg = load_config(args.config)
    if args.url:
        cfg.camera.url = args.url
    gallery = Gallery(cfg.gallery_path, model=cfg.recognition.model)
    if not gallery.entries():
        print("No faces enrolled yet: run enroll.bat --name <you> --allow first.")
        return 1

    kind = "impostor" if args.impostor else "genuine"
    print(f"calibrate ({kind}): {'someone else' if args.impostor else 'you (enrolled)'} look at the camera, "
          f"move a little, for {args.seconds:.0f} s ...")
    recognizer = FaceRecognizer(cfg.recognition, gallery, logger=print)
    camera = CameraWorker(cfg.camera, logger=print)
    camera.start()

    sims: list[float] = []
    reasons: dict[str, int] = {}
    frames = 0
    started = time.time()
    try:
        while time.time() - started < args.seconds:
            frame = camera.read()
            if frame is None:
                time.sleep(0.05)
                continue
            analysis = recognizer.analyze(frame.image)
            if not analysis.faces:
                continue
            face = analysis.faces[0]          # largest
            frames += 1
            if face.usable:
                sims.append(face.similarity)
            else:
                reasons[face.reason or "unusable"] = reasons.get(face.reason or "unusable", 0) + 1
    finally:
        camera.stop()

    if not frames:
        print("No face was seen. Check the camera URL and the lighting.")
        return 1

    stats = summarize(sims)
    rejected = frames - len(sims)
    print(f"\n{frames} frames with a face: {len(sims)} usable, {rejected} rejected by the quality gate")
    if reasons:
        print("  rejected because: " + ", ".join(f"{k} {v}" for k, v in sorted(reasons.items(), key=lambda kv: -kv[1])))
    if sims:
        print(
            f"  similarity   p5 {stats['p5']:.2f}  p25 {stats['p25']:.2f}  median {stats['p50']:.2f}  "
            f"p75 {stats['p75']:.2f}  p95 {stats['p95']:.2f}  max {stats['max']:.2f}"
        )

    results = {}
    if RESULT_PATH.is_file():
        try:
            results = json.loads(RESULT_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            results = {}
    results[kind] = {**stats, "frames": frames, "rejected": rejected, "model": cfg.recognition.model}
    RESULT_PATH.parent.mkdir(parents=True, exist_ok=True)
    RESULT_PATH.write_text(json.dumps(results, indent=2), encoding="utf-8")

    genuine, impostor = results.get("genuine"), results.get("impostor")
    print()
    if genuine and genuine["n"]:
        if genuine["p10"] < cfg.recognition.threshold:
            print(
                f"  note: 10% of YOUR usable frames score below the threshold ({genuine['p10']:.2f} < "
                f"{cfg.recognition.threshold}). Re-enroll (10 samples, more angles) before lowering the threshold."
            )
        else:
            print(f"  your faces score at least {genuine['p10']:.2f} in 90% of the usable frames: good.")
    if genuine and impostor and genuine["n"] and impostor["n"]:
        low, high = impostor["p95"], genuine["p10"]
        if low >= high:
            print(
                f"  WARNING: a stranger's p95 ({low:.2f}) is as high as your p10 ({high:.2f}); the scores overlap. "
                "Re-enroll, improve the lighting, or try recognition.model = buffalo_l (re-enroll after switching)."
            )
        else:
            threshold = round(min(0.6, max(0.35, (low + high) / 2.0)), 2)
            print(f"  suggestion: recognition.threshold = {threshold}   (stranger p95 {low:.2f} .. you p10 {high:.2f})")
            print(f"              presence.open_similarity = {round(min(0.65, threshold + 0.05), 2)}")
    elif not args.impostor:
        print("  next: run  calibrate.bat --impostor  with someone else to get a threshold suggestion.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
