"""Offline checks for the garage gate (no camera, no MQTT, no models).

    test_gate.bat            (or: python -m facecam.test_gate)
"""

from __future__ import annotations

from .config import GarageConfig
from .recognizer import FaceResult
from .service import GarageGate


class FakeEvents:
    def __init__(self):
        self.items: list[tuple[str, dict]] = []

    def add(self, kind: str, **data) -> None:
        self.items.append((kind, data))

    def kinds(self) -> list[str]:
        return [kind for kind, _ in self.items]


class FakeGarage:
    command_topic = "test/garage/set"

    def __init__(self, armed: bool = True):
        self.enabled = armed
        self.door_state = "unknown"
        self.calls: list[str] = []

    def open(self, name, similarity):
        self.calls.append("open")
        return True, "sent"

    def close_door(self, name="", similarity=0.0):
        self.calls.append("close")
        return True, "sent"


def face(name: str | None, *, known=True, allowed=True, sim=0.8) -> FaceResult:
    return FaceResult(bbox=(0, 0, 100, 100), det_score=0.9, name=name, similarity=sim, known=known, allowed=allowed)


BASE = 1_000_000.0  # like time.time(): the gate's timers start at 0

ALLOWED = lambda: [face("Alice")]          # noqa: E731
DENIED = lambda: [face("Mallory", allowed=False)]   # noqa: E731
UNKNOWN = lambda: [face(None, known=False, allowed=False, sim=0.1)]  # noqa: E731


def make(**overrides):
    cfg = GarageConfig(enabled=True, confirm_frames=3, cooldown_s=30, retry_s=1, auto_close=True, close_after_s=20)
    for key, value in overrides.items():
        setattr(cfg, key, value)
    events = FakeEvents()
    return GarageGate(cfg, events), FakeGarage(), events


def feed(gate, garage, faces_fn, start, seconds, step=0.5):
    t = start
    end = start + seconds
    while t < end:
        gate.update(faces_fn() if faces_fn else [], t, garage)
        t += step
    return t


def test_needs_confirm_frames():
    gate, garage, _ = make()
    gate.update(ALLOWED(), BASE, garage)
    gate.update(ALLOWED(), BASE + 0.5, garage)
    assert garage.calls == [], "must not open before 3 agreeing frames"
    gate.update(ALLOWED(), BASE + 1.0, garage)
    assert garage.calls == ["open"]


def test_denied_and_unknown_never_open():
    for faces_fn in (DENIED, UNKNOWN):
        gate, garage, _ = make()
        feed(gate, garage, faces_fn, BASE, 10)
        assert garage.calls == [], f"{faces_fn.__name__ if hasattr(faces_fn, '__name__') else faces_fn} opened"


def test_disarmed_never_opens_but_logs():
    gate, garage, events = make()
    garage.enabled = False
    feed(gate, garage, ALLOWED, BASE, 5)
    assert garage.calls == []
    assert "garage_would_open" in events.kinds()


def test_cooldown_blocks_repeat():
    gate, garage, _ = make(cooldown_s=30)
    feed(gate, garage, ALLOWED, BASE, 10)            # opens once, person still in front
    assert garage.calls.count("open") == 1


def test_auto_close_after_person_leaves():
    gate, garage, events = make(close_after_s=20)
    t = feed(gate, garage, ALLOWED, BASE, 3)
    assert garage.calls == ["open"]
    t = feed(gate, garage, None, t, 19)           # 19 s gone: still open
    assert "close" not in garage.calls
    feed(gate, garage, None, t, 3)                # > 20 s gone: closes, once
    assert garage.calls == ["open", "close"]
    feed(gate, garage, None, t + 3, 30)
    assert garage.calls == ["open", "close"], "must close only once"
    assert "garage_close" in events.kinds()


def test_person_returning_keeps_it_open():
    gate, garage, _ = make(close_after_s=20)
    t = feed(gate, garage, ALLOWED, BASE, 3)
    t = feed(gate, garage, None, t, 15)
    t = feed(gate, garage, ALLOWED, t, 3)         # back before 20 s
    t = feed(gate, garage, None, t, 15)
    assert "close" not in garage.calls


def test_never_closes_a_door_it_did_not_open():
    gate, garage, _ = make()
    feed(gate, garage, None, BASE, 100)
    assert garage.calls == []
    feed(gate, garage, DENIED, BASE + 100, 100)
    assert garage.calls == []


def test_auto_close_off_by_default():
    gate, garage, _ = make(auto_close=False)
    t = feed(gate, garage, ALLOWED, BASE, 3)
    feed(gate, garage, None, t, 60)
    assert garage.calls == ["open"]


def test_closes_even_if_disarmed_meanwhile():
    gate, garage, _ = make()
    t = feed(gate, garage, ALLOWED, BASE, 3)
    garage.enabled = False                        # disarm while the door is open
    feed(gate, garage, None, t, 25)
    assert garage.calls == ["open", "close"], "disarming must not leave the door stuck open"


def test_door_already_closed_by_someone_else():
    gate, garage, _ = make()
    t = feed(gate, garage, ALLOWED, BASE, 3)
    garage.door_state = "closed"                  # ESP32 reports closed (manual close)
    feed(gate, garage, None, t + 5, 40)
    assert garage.calls == ["open"], "no redundant close when the ESP32 already reports closed"


def test_close_works_without_frames():
    gate, garage, _ = make(close_after_s=20)
    t = feed(gate, garage, ALLOWED, BASE, 3)
    gate.check_close(t + 25, garage)              # camera lost: main loop calls check_close
    assert garage.calls == ["open", "close"]


def main() -> int:
    tests = [(name, fn) for name, fn in sorted(globals().items()) if name.startswith("test_") and callable(fn)]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f"ok    {name}")
        except AssertionError as exc:
            failed += 1
            print(f"FAIL  {name}: {exc}")
    print(f"\n{len(tests) - failed}/{len(tests)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
