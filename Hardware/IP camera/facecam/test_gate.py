"""Offline checks for the garage gate (no camera, no MQTT, no models).

    test_gate.bat            (or: python -m facecam.test_gate)

The gate receives the smoothed presence (see presence.py / test_presence.py) and
turns it into open / close commands.
"""

from __future__ import annotations

from .config import GarageConfig
from .presence import ALLOWED, DENIED, LOOKING, NONE, UNKNOWN, PresenceState
from .service import GarageGate

BASE = 1_000_000.0     # like time.time()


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


def presence(state: str, now: float, *, last_allowed: float | None = None, name: str = "Alice") -> PresenceState:
    return PresenceState(
        state=state,
        name=name if state in (ALLOWED, DENIED) else None,
        similarity=0.62,
        since=now,
        last_allowed_at=last_allowed if last_allowed is not None else (now if state == ALLOWED else 0.0),
    )


def make(**overrides):
    cfg = GarageConfig(enabled=True, cooldown_s=30, retry_s=1, auto_close=True, close_after_s=10)
    for key, value in overrides.items():
        setattr(cfg, key, value)
    events = FakeEvents()
    return GarageGate(cfg, events), FakeGarage(), events


class Clock:
    """Feeds the gate one presence state per 0.5 s and remembers when the person was last seen."""

    def __init__(self, gate, garage, start=BASE):
        self.gate, self.garage, self.t, self.last_allowed = gate, garage, start, None

    def stay(self, state: str, seconds: float, step: float = 0.5, name: str = "Alice"):
        end = self.t + seconds
        while self.t < end:
            if state == ALLOWED:
                self.last_allowed = self.t
            self.gate.update(presence(state, self.t, last_allowed=self.last_allowed, name=name), self.t, self.garage)
            self.t += step


def test_allowed_presence_opens_once():
    gate, garage, _ = make()
    Clock(gate, garage).stay(ALLOWED, 10)
    assert garage.calls == ["open"], "opens once, not every frame"


def test_other_states_never_open():
    for state in (NONE, LOOKING, DENIED, UNKNOWN):
        gate, garage, _ = make()
        Clock(gate, garage).stay(state, 30)
        assert garage.calls == [], f"{state} opened the garage"


def test_disarmed_never_opens_but_logs():
    gate, garage, events = make()
    garage.enabled = False
    Clock(gate, garage).stay(ALLOWED, 5)
    assert garage.calls == []
    assert "garage_would_open" in events.kinds()


def test_cooldown_blocks_a_second_open():
    gate, garage, _ = make(cooldown_s=30)
    clock = Clock(gate, garage)
    clock.stay(ALLOWED, 3)
    clock.stay(NONE, 5)
    clock.stay(ALLOWED, 3)            # back within the cooldown
    assert garage.calls.count("open") == 1


def test_auto_close_after_person_leaves():
    gate, garage, events = make(close_after_s=10)
    clock = Clock(gate, garage)
    clock.stay(ALLOWED, 3)
    assert garage.calls == ["open"]
    clock.stay(NONE, 9)               # 9 s gone: still open
    assert "close" not in garage.calls
    clock.stay(NONE, 3)               # > 10 s gone: closes, once
    assert garage.calls == ["open", "close"]
    clock.stay(NONE, 30)
    assert garage.calls == ["open", "close"], "must close only once"
    assert "garage_close" in events.kinds()


def test_looking_away_does_not_close_early():
    gate, garage, _ = make(close_after_s=10)
    clock = Clock(gate, garage)
    clock.stay(ALLOWED, 3)
    clock.stay(LOOKING, 8)            # turned to the screen for 8 s
    clock.stay(ALLOWED, 3)            # back
    clock.stay(LOOKING, 8)
    assert "close" not in garage.calls


def test_never_closes_a_door_it_did_not_open():
    gate, garage, _ = make()
    clock = Clock(gate, garage)
    clock.stay(NONE, 100)
    clock.stay(DENIED, 100)
    assert garage.calls == []


def test_auto_close_can_be_turned_off():
    gate, garage, _ = make(auto_close=False)
    clock = Clock(gate, garage)
    clock.stay(ALLOWED, 3)
    clock.stay(NONE, 60)
    assert garage.calls == ["open"]


def test_closes_even_if_disarmed_meanwhile():
    gate, garage, _ = make()
    clock = Clock(gate, garage)
    clock.stay(ALLOWED, 3)
    garage.enabled = False            # disarm while the door is open
    clock.stay(NONE, 15)
    assert garage.calls == ["open", "close"], "disarming must not leave the door stuck open"


def test_door_already_closed_by_someone_else():
    gate, garage, _ = make()
    clock = Clock(gate, garage)
    clock.stay(ALLOWED, 3)
    garage.door_state = "closed"      # the ESP32 reports closed (manual close)
    clock.stay(NONE, 40)
    assert garage.calls == ["open"], "no redundant close when the ESP32 already reports closed"


def test_close_works_without_frames():
    gate, garage, _ = make(close_after_s=10)
    clock = Clock(gate, garage)
    clock.stay(ALLOWED, 3)
    gate.check_close(clock.t + 15, garage)          # camera lost: the main loop still calls check_close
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
