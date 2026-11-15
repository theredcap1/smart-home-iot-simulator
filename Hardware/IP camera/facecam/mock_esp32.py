"""Stand-in for the ESP32 garage, to test FaceCam without the board.

Behaves like the sketch (sketch_nov11a.ino):
  * subscribes to  <prefix>/garage/set   (ON / 1 / TRUE / OPEN opens, anything else closes)
  * publishes the retained state on <prefix>/garage  (ON = open, OFF = closed)
  * "gate LED": prints OPEN / CLOSED with the time

    mock_esp32.bat                              # uses garage.* from config.json
    mock_esp32.bat --prefix facecam-test/ab12cd # private topic (recommended)

Use the SAME prefix for FaceCam (garage.prefix or FACECAM_GARAGE_PREFIX).
"""

from __future__ import annotations

import argparse
import secrets
import sys
import time
from datetime import datetime

import paho.mqtt.client as mqtt

from .config import load_config
from .garage import parse_door_state


def stamp() -> str:
    return datetime.now().strftime("%H:%M:%S")


def main() -> int:
    parser = argparse.ArgumentParser(prog="facecam.mock_esp32", description="Fake ESP32 garage for testing.")
    parser.add_argument("--config", help="Path to config.json")
    parser.add_argument("--prefix", help="Topic prefix (default garage.prefix from config.json)")
    parser.add_argument("--suggest-prefix", action="store_true", help="Print a random private prefix and exit")
    args = parser.parse_args()
    try:
        sys.stdout.reconfigure(line_buffering=True)   # show lines at once, also when piped
    except Exception:
        pass

    if args.suggest_prefix:
        print(f"facecam-test/{secrets.token_hex(4)}")
        return 0

    cfg = load_config(args.config).garage
    prefix = (args.prefix or cfg.prefix).strip().strip("/")
    command_topic = f"{prefix}/{cfg.command_topic.lstrip('/')}"
    state_topic = f"{prefix}/{cfg.state_topic.lstrip('/')}"
    event_topic = f"{prefix}/{cfg.event_topic.lstrip('/')}" if cfg.event_topic else ""
    telemetry_topic = f"{prefix}/{cfg.telemetry_topic.lstrip('/')}" if cfg.telemetry_topic else ""
    state = {"open": False}

    def publish_telemetry(client) -> None:
        """Like the sketch: a non-retained reading (here: fixed numbers) so FaceCam sees a live board."""

        if telemetry_topic:
            client.publish(
                telemetry_topic,
                '{"temp":21.5,"hum":45.0,"brightness_pct":60,"motion":0,"garage_open":%s}' % ("true" if state["open"] else "false"),
                qos=0,
                retain=False,
            )

    def publish_state(client) -> None:
        client.publish(state_topic, "ON" if state["open"] else "OFF", qos=1, retain=True)

    def on_connect(client, userdata, flags, reason_code, properties=None):
        if int(getattr(reason_code, "value", reason_code)) != 0:
            print(f"[{stamp()}] MQTT connect failed: {reason_code}")
            return
        print(f"[{stamp()}] connected to {cfg.broker}:{cfg.port}")
        print(f"[{stamp()}] listening on {command_topic}")
        client.subscribe(command_topic, qos=1)
        if event_topic:
            client.subscribe(event_topic, qos=0)
        publish_state(client)            # like the sketch on (re)connect
        publish_telemetry(client)
        print(f"[{stamp()}] garage is CLOSED (waiting for a face)")

    def on_message(client, userdata, message):
        text = message.payload.decode("utf-8", errors="replace").strip()
        if message.topic == event_topic:
            print(f"[{stamp()}] face event: {text}")
            return
        wants_open = parse_door_state(text) == "open"
        if wants_open != state["open"]:
            state["open"] = wants_open
            print(f"[{stamp()}] >>> GARAGE {'OPEN  (gate LED ON)' if wants_open else 'CLOSED (gate LED off)'}  [{text!r}]")
        else:
            print(f"[{stamp()}] command {text!r}: already {'open' if wants_open else 'closed'}")
        publish_state(client)

    client = mqtt.Client(
        mqtt.CallbackAPIVersion.VERSION2,
        client_id=f"mock-esp32-{secrets.token_hex(3)}",
        protocol=mqtt.MQTTv311,
    )
    if cfg.username:
        client.username_pw_set(cfg.username, cfg.password or None)
    if cfg.tls:
        client.tls_set()
    client.reconnect_delay_set(min_delay=1, max_delay=30)
    client.on_connect = on_connect
    client.on_message = on_message

    if prefix == "houssem/smarthome":
        print("WARNING: this is the real house's public topic. A real ESP32 on it would react too.")
        print("         Prefer a private one:  mock_esp32.bat --prefix facecam-test/<random>\n")

    print(f"mock ESP32 garage - prefix {prefix!r} (Ctrl+C to stop)")
    client.connect_async(cfg.broker, cfg.port, keepalive=30)
    client.loop_start()
    last_telemetry = time.time()
    try:
        while True:
            time.sleep(0.5)
            if time.time() - last_telemetry >= 30 and client.is_connected():
                publish_telemetry(client)       # the real board does this every 60 s
                last_telemetry = time.time()
    except KeyboardInterrupt:
        print("\nstopping")
    finally:
        client.disconnect()
        client.loop_stop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
