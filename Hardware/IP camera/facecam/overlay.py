"""Draw face boxes and status text on the live frame."""

from __future__ import annotations

import time

import cv2
import numpy as np

from .presence import PresenceState
from .recognizer import FaceResult

GREEN = (60, 180, 60)
ORANGE = (40, 150, 255)
RED = (50, 50, 220)
GREY = (120, 120, 120)
WHITE = (245, 245, 245)
BLACK = (18, 18, 18)


def _label(
    image: np.ndarray,
    text: str,
    x: int,
    y: int,
    color: tuple[int, int, int],
) -> None:
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.55
    thickness = 1
    (width, height), baseline = cv2.getTextSize(text, font, scale, thickness)
    x = max(2, min(x, image.shape[1] - width - 8))
    y = max(height + 8, min(y, image.shape[0] - 4))
    cv2.rectangle(
        image,
        (x, y - height - 6),
        (x + width + 8, y + baseline + 2),
        color,
        -1,
    )
    cv2.putText(
        image,
        text,
        (x + 4, y),
        font,
        scale,
        WHITE,
        thickness,
        cv2.LINE_AA,
    )


def _badge(
    image: np.ndarray,
    text: str,
    color: tuple[int, int, int],
) -> None:
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.55
    thickness = 1
    (width, height), baseline = cv2.getTextSize(text, font, scale, thickness)
    x = image.shape[1] - width - 18
    y = 27
    cv2.rectangle(image, (x - 8, 8), (x + width + 8, 8 + height + baseline + 6), color, -1)
    cv2.putText(
        image,
        text,
        (x, 8 + height + 2),
        font,
        scale,
        WHITE,
        thickness,
        cv2.LINE_AA,
    )


def draw_overlay(
    frame: np.ndarray,
    faces: list[FaceResult],
    *,
    camera_fps: float,
    recognition_fps: float,
    inference_ms: float,
    garage_label: str,
    garage_ok: bool,
    title: str = "FaceCam",
    presence: PresenceState | None = None,
) -> np.ndarray:
    image = frame.copy()
    height, width = image.shape[:2]

    cv2.rectangle(image, (0, 0), (width, 38), BLACK, -1)
    stats = (
        f"{title}  |  cam {camera_fps:4.1f} fps  "
        f"face {recognition_fps:4.1f} fps  {inference_ms:4.0f} ms"
    )
    cv2.putText(
        image,
        stats,
        (10, 25),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.55,
        WHITE,
        1,
        cv2.LINE_AA,
    )
    _badge(image, garage_label, GREEN if garage_ok else GREY)

    if presence is not None:
        chip = {
            "allowed": (f"PRESENT: {presence.name} {presence.similarity:.2f}", GREEN),
            "denied": (f"{presence.name} - NOT ALLOWED", ORANGE),
            "unknown": ("Unknown person", RED),
            "looking": ("Look at the camera", GREY),
        }.get(presence.state)
        if chip is not None:
            _label(image, chip[0], 10, 66, chip[1])

    for face in faces:
        x1, y1, x2, y2 = face.bbox
        if not face.usable:
            hint = {
                "turned": "turned away",
                "blurry": "blurry / moving",
                "small": "too far",
                "low quality": "poor view",
            }.get(face.reason, "not usable")
            cv2.rectangle(image, (x1, y1), (x2, y2), GREY, 1)
            _label(image, hint, x1, y1 - 6, GREY)
            continue
        if face.known and face.allowed:
            color = GREEN
            text = f"{face.name} {face.similarity:.2f}"
        elif face.known:
            color = ORANGE
            text = f"{face.name} {face.similarity:.2f} DENIED"
        else:
            color = RED
            text = f"Unknown {face.similarity:.2f}"

        cv2.rectangle(image, (x1, y1), (x2, y2), color, 2)
        _label(image, text, x1, y1 - 6, color)

    stamp = time.strftime("%H:%M:%S")
    cv2.putText(
        image,
        stamp,
        (10, height - 10),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.5,
        (200, 200, 200),
        1,
        cv2.LINE_AA,
    )
    return image


def draw_enroll_overlay(
    frame: np.ndarray,
    faces: list[tuple[object, np.ndarray]],
    *,
    collected: int,
    wanted: int,
    name: str,
    hint: str = "",
    usable: bool = True,
) -> np.ndarray:
    image = frame.copy()
    height, width = image.shape[:2]
    cv2.rectangle(image, (0, 0), (width, 38), BLACK, -1)
    text = f"Enroll {name}: {collected}/{wanted} samples  (q = cancel)"
    cv2.putText(image, text, (10, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.55, WHITE, 1, cv2.LINE_AA)

    if faces:
        face, _ = faces[0]
        x1, y1, x2, y2 = (int(value) for value in face.bbox)
        color = (GREEN if usable else GREY) if len(faces) == 1 else ORANGE
        cv2.rectangle(image, (x1, y1), (x2, y2), color, 2)
        label = (hint or "Hold still") if len(faces) == 1 else "Only one person, please"
        _label(image, label, x1, y1 - 6, color)
    else:
        cv2.putText(
            image,
            "No face detected",
            (10, height - 16),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.6,
            RED,
            1,
            cv2.LINE_AA,
        )
    return image
