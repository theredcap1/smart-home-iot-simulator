"""MQTT garage trigger for the real ESP32 house (HiveMQ).

The existing sketch subscribes to ``houssem/smarthome/garage/set`` and treats
``ON`` as "open the garage".  This module only publishes that command; it never
talks to the ESP32 directly.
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


class GarageController:
    def __init__(self, cfg: GarageConfig, logger: Callable[[str], None] = print):
        self.cfg = cfg
        self.logger = logger
        self.connected = False
        self.last_error = ""
        self.last_open: float | None = None
        self.last_message = ""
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

    # --------------------------------------------------------------- helpers
    def _topic(self, suffix: str) -> str:
        return f"{self.cfg.prefix.rstrip('/')}/{suffix.lstrip('/')}"

    @property
    def command_topic(self) -> str:
        return self._topic(self.cfg.command_topic)

    @property
    def event_topic(self) -> str:
        return self._topic(self.cfg.event_topic) if self.cfg.event_topic else ""

    # -------------------------------------------------------------- callbacks
    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        if _rc_value(reason_code) == 0:
            self.connected = True
            self.last_error = ""
            self.logger(
                f"garage: MQTT connected to {self.cfg.broker}:{self.cfg.port} "
                f"(command {self.command_topic})"
            )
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

    # ------------------------------------------------------------------ start
    def start(self) -> None:
        if not self.cfg.enabled:
            self.logger("garage: disabled (recognition only)")
            return
        self.logger(f"garage: connecting to {self.cfg.broker}:{self.cfg.port}")
        try:
            self.client.connect_async(self.cfg.broker, self.cfg.port, keepalive=30)
            self.client.loop_start()
        except Exception as exc:
            self.last_error = str(exc)
            self.logger(f"garage: cannot start MQTT: {exc}")

    def close(self) -> None:
        try:
            self.client.disconnect()
        except Exception:
            pass
        try:
            self.client.loop_stop()
        except Exception:
            pass

    # ------------------------------------------------------------------ open
    def publish_command(self, payload: str) -> tuple[bool, str]:
        """Publish an arbitrary payload to the garage command topic."""

        if not self.cfg.enabled:
            return False, "garage disabled"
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
        return True, "sent"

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
        return {
            "enabled": bool(self.cfg.enabled),
            "connected": bool(self.client.is_connected()),
            "broker": self.cfg.broker,
            "port": self.cfg.port,
            "topic": self.command_topic,
            "event_topic": self.event_topic,
            "last_open": (
                datetime.fromtimestamp(last_open).strftime("%H:%M:%S")
                if last_open
                else None
            ),
            "last_error": self.last_error,
            "cooldown_s": self.cfg.cooldown_s,
        }
