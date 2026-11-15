"""MQTT garage trigger for the real ESP32 house (HiveMQ).

The existing sketch subscribes to ``houssem/smarthome/garage/set`` and treats
``ON`` as "open the garage" (and anything else as "close").  This module only
publishes those commands and listens to the retained state the sketch publishes
on ``<prefix>/garage``; it never talks to the ESP32 directly.

"Armed" is a runtime switch: FaceCam may only publish commands while armed.  It
starts from ``garage.enabled`` in the config and can be toggled from the web
page (``POST /garage/arm`` / ``/garage/disarm``).  The MQTT connection is only
opened the first time it is armed.
"""

from __future__ import annotations

import json
import threading
import time
from datetime import datetime
from typing import Callable

import paho.mqtt.client as mqtt

from .config import GarageConfig


def _rc_value(reason_code) -> int:
    """paho v2 gives a ReasonCode object; older code may give an int."""

    return int(getattr(reason_code, "value", reason_code))


def parse_door_state(payload: str) -> str:
    """Same truthy words as the sketch (isTrue): ON/1/TRUE/OPEN means open."""

    return "open" if payload.strip().upper() in {"ON", "1", "TRUE", "OPEN"} else "closed"


class GarageController:
    def __init__(self, cfg: GarageConfig, logger: Callable[[str], None] = print):
        self.cfg = cfg
        self.logger = logger
        self.armed = bool(cfg.enabled)
        self.connected = False
        self.last_error = ""
        self.last_open: float | None = None
        self.last_message = ""
        self._door_state = "unknown"     # last state seen on <prefix>/<state_topic> (may be stale!)
        self.door_state_at: float | None = None
        self.esp32_last_seen: float | None = None    # last NON-retained message from the board
        self.connected_at: float | None = None
        self.last_ack = ""               # "" (nothing sent) | "ok" | "none" (sent, no answer)
        self.event_sink: Callable[..., object] | None = None   # e.g. EventLog.add
        self._started = False
        self._lock = threading.Lock()

        self.client = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2,
            client_id=cfg.client_id,
            protocol=mqtt.MQTTv311,
        )
        if cfg.username:
            self.client.username_pw_set(cfg.username, cfg.password or None)
        if cfg.tls:
            self.client.tls_set()
        self.client.reconnect_delay_set(min_delay=1, max_delay=30)
        self.client.on_connect = self._on_connect
        self.client.on_disconnect = self._on_disconnect
        self.client.on_publish = self._on_publish
        self.client.on_message = self._on_message

    # --------------------------------------------------------------- helpers
    def _topic(self, suffix: str) -> str:
        return f"{self.cfg.prefix.rstrip('/')}/{suffix.lstrip('/')}"

    @property
    def enabled(self) -> bool:
        """True while armed (kept as ``enabled`` for the existing callers)."""

        return self.armed

    @property
    def telemetry_topic(self) -> str:
        return self._topic(self.cfg.telemetry_topic) if self.cfg.telemetry_topic else ""

    # ------------------------------------------------------------- ESP32 truth
    def esp32_state(self, now: float | None = None) -> str:
        """online | offline | checking.

        The ESP32 publishes a non-retained telemetry message every 60 s and echoes
        every state change; retained messages stay on the broker after the board is
        switched off, so they prove nothing.
        """

        now = time.time() if now is None else now
        seen = self.esp32_last_seen
        if seen is not None and now - seen <= self.cfg.esp32_timeout_s:
            return "online"
        if seen is None and self.connected_at is not None and now - self.connected_at < self.cfg.esp32_timeout_s - 20:
            return "checking"      # telemetry only comes once a minute: give it time
        return "offline"

    @property
    def door_state(self) -> str:
        """open | closed | unknown. Only trusted while the ESP32 is online."""

        return self._door_state if self.esp32_state() == "online" else "unknown"

    @property
    def command_topic(self) -> str:
        return self._topic(self.cfg.command_topic)

    @property
    def event_topic(self) -> str:
        return self._topic(self.cfg.event_topic) if self.cfg.event_topic else ""

    @property
    def state_topic(self) -> str:
        return self._topic(self.cfg.state_topic) if self.cfg.state_topic else ""

    # -------------------------------------------------------------- callbacks
    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        if _rc_value(reason_code) == 0:
            self.connected = True
            self.last_error = ""
            self.connected_at = time.time()
            self.logger(
                f"garage: MQTT connected to {self.cfg.broker}:{self.cfg.port} "
                f"(command {self.command_topic})"
            )
            if self.state_topic:
                client.subscribe(self.state_topic, qos=0)
            if self.telemetry_topic:
                client.subscribe(self.telemetry_topic, qos=0)
        else:
            self.connected = False
            self.last_error = f"MQTT connect failed: {reason_code}"
            self.logger(f"garage: {self.last_error}")

    def _on_disconnect(self, client, userdata, disconnect_flags, reason_code, properties=None):
        self.connected = False
        if _rc_value(reason_code) != 0:
            self.last_error = f"MQTT disconnected: {reason_code}"
            self.logger(f"garage: {self.last_error}")

    def _on_publish(self, client, userdata, mid, reason_code, properties=None):
        self.last_message = f"published mid={mid}"

    def _on_message(self, client, userdata, message):
        now = time.time()
        if not message.retain:
            # A retained message is just the broker replaying history; only a live
            # one proves the board is there.
            first = self.esp32_last_seen is None or now - self.esp32_last_seen > self.cfg.esp32_timeout_s
            self.esp32_last_seen = now
            if first:
                self.logger("garage: the ESP32 is online")
        if message.topic != self.state_topic:
            return
        try:
            payload = message.payload.decode("utf-8", errors="replace")
        except Exception:
            return
        state = parse_door_state(payload)
        with self._lock:
            changed = state != self._door_state
            self._door_state = state
            self.door_state_at = now
        if changed:
            note = " (retained: may be out of date)" if message.retain else ""
            self.logger(f"garage: door is {state} (reported by the ESP32){note}")

    # ------------------------------------------------------------------ start
    def start(self) -> None:
        """Open the MQTT connection (only once, and only when armed)."""

        if not self.armed:
            self.logger("garage: disarmed (recognition only)")
            return
        if self._started:
            return
        self._started = True
        self.logger(f"garage: connecting to {self.cfg.broker}:{self.cfg.port}")
        try:
            self.client.connect_async(self.cfg.broker, self.cfg.port, keepalive=30)
            self.client.loop_start()
        except Exception as exc:
            self._started = False
            self.last_error = str(exc)
            self.logger(f"garage: cannot start MQTT: {exc}")

    def arm(self) -> None:
        if not self.armed:
            self.armed = True
            self.logger("garage: ARMED (an allowed face may now open the garage)")
        self.start()

    def disarm(self) -> None:
        if self.armed:
            self.armed = False
            self.logger("garage: DISARMED (recognition only)")

    def close(self) -> None:
        """Disconnect MQTT (shutdown).  Use close_door() to close the garage."""

        try:
            self.client.disconnect()
        except Exception:
            pass
        try:
            self.client.loop_stop()
        except Exception:
            pass

    # ---------------------------------------------------------------- commands
    def publish_command(self, payload: str, *, force: bool = False) -> tuple[bool, str]:
        """Publish an arbitrary payload to the garage command topic.

        Needs the garage to be armed unless ``force`` (used to close a door that
        FaceCam itself opened, so disarming never leaves it stuck open).
        """

        if not self.armed and not force:
            return False, "garage disarmed"
        if not self.client.is_connected():
            return False, "MQTT offline"

        try:
            info = self.client.publish(
                self.command_topic,
                payload,
                qos=1,
                retain=self.cfg.retain_command,
            )
            if info.rc != mqtt.MQTT_ERR_SUCCESS:
                return False, f"publish failed rc={info.rc}"
            try:
                info.wait_for_publish(timeout=2.0)
            except (RuntimeError, ValueError):
                pass
        except Exception as exc:
            return False, str(exc)

        return True, "sent"

    def open(self, name: str, similarity: float) -> tuple[bool, str]:
        """Publish the garage open command.  Returns ``(sent, message)``."""

        sent, message = self.publish_command(self.cfg.open_payload)
        if not sent:
            return sent, message

        with self._lock:
            self.last_open = time.time()
        self._publish_event(name, similarity, "open")
        self._expect_ack(self.cfg.open_payload)
        return True, "sent"

    def close_door(self, name: str = "", similarity: float = 0.0) -> tuple[bool, str]:
        """Publish the close command (allowed even when disarmed)."""

        sent, message = self.publish_command(self.cfg.close_payload, force=True)
        if sent:
            self._publish_event(name, similarity, "close")
            self._expect_ack(self.cfg.close_payload)
        return sent, message

    def _expect_ack(self, payload: str) -> None:
        """The sketch echoes its new state after every command: check that it did."""

        sent_at = time.time()
        self.last_ack = ""
        timer = threading.Timer(self.cfg.ack_timeout_s, self._check_ack, args=(payload, sent_at))
        timer.daemon = True
        timer.start()

    def _check_ack(self, payload: str, sent_at: float) -> None:
        with self._lock:
            echoed = (
                self.door_state_at is not None
                and self.door_state_at >= sent_at
                and self._door_state == parse_door_state(payload)
            )
        if echoed:
            self.last_ack = "ok"
            return
        self.last_ack = "none"
        state = self.esp32_state()
        self.logger(
            f"garage: command {payload!r} sent, but the ESP32 did not answer "
            f"({'it looks offline' if state != 'online' else 'it is online but did not confirm'})"
        )
        if self.event_sink is not None:
            try:
                self.event_sink("garage_unacked", command=payload, esp32=state)
            except Exception:
                pass

    def _publish_event(self, name: str, similarity: float, action: str) -> None:
        if not self.event_topic or not self.client.is_connected():
            return
        payload = json.dumps(
            {
                "event": f"garage_{action}",
                "name": name,
                "similarity": round(float(similarity), 3),
                "source": "facecam",
                "ts": round(time.time(), 3),
            },
            separators=(",", ":"),
        )
        try:
            self.client.publish(self.event_topic, payload, qos=0, retain=False)
        except Exception:
            pass

    # ---------------------------------------------------------------- status
    def status(self) -> dict:
        with self._lock:
            last_open = self.last_open
        now = time.time()
        return {
            "enabled": bool(self.armed),
            "armed": bool(self.armed),
            "connected": bool(self.client.is_connected()),
            "esp32": self.esp32_state(now),
            "esp32_seen_s_ago": round(now - self.esp32_last_seen, 1) if self.esp32_last_seen else None,
            "door_state": self.door_state,
            "last_ack": self.last_ack,
            "auto_close": bool(self.cfg.auto_close),
            "close_after_s": self.cfg.close_after_s,
            "broker": self.cfg.broker,
            "port": self.cfg.port,
            "topic": self.command_topic,
            "event_topic": self.event_topic,
            "state_topic": self.state_topic,
            "last_open": (
                datetime.fromtimestamp(last_open).strftime("%H:%M:%S")
                if last_open
                else None
            ),
            "last_error": self.last_error,
            "cooldown_s": self.cfg.cooldown_s,
        }
