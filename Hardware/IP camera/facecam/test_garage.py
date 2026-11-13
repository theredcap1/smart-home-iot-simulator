"""Publish a garage command to HiveMQ (last step, test tool).

    python -m facecam.test_garage --state on
    python -m facecam.test_garage --state off
"""

from __future__ import annotations

import argparse
import time

from .config import load_config
from .garage import GarageController


def main() -> int:
    parser = argparse.ArgumentParser(prog="facecam.test_garage", description="Test the garage MQTT command.")
    parser.add_argument("--config", help="Path to config.json")
    parser.add_argument("--state", choices=["on", "off"], default="on", help="ON opens, OFF closes")
    parser.add_argument("--timeout", type=float, default=10.0, help="Seconds to wait for MQTT")
    args = parser.parse_args()

    cfg = load_config(args.config)
    cfg.garage.enabled = True  # this tool is the explicit opt-in

    controller = GarageController(cfg.garage, logger=print)
    controller.start()

    deadline = time.time() + args.timeout
    while time.time() < deadline and not controller.client.is_connected():
        time.sleep(0.1)

    if not controller.client.is_connected():
        print(f"MQTT: not connected ({controller.last_error or 'timeout'})")
        print(f"broker: {cfg.garage.broker}:{cfg.garage.port}")
        controller.close()
        return 1

    payload = "ON" if args.state == "on" else "OFF"
    print(f"publishing {payload!r} to {controller.command_topic}")
    sent, message = controller.publish_command(payload)
    print(f"result: {'sent' if sent else 'failed'} ({message})")
    time.sleep(1.0)
    controller.close()
    return 0 if sent else 1


if __name__ == "__main__":
    raise SystemExit(main())
