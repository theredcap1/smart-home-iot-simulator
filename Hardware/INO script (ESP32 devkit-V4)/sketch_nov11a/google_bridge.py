import asyncio
import paho.mqtt.client as mqtt
from sinricpro import (
    SinricPro,
    SinricProConfig,
    SinricProLight,
    SinricProGarageDoor,
)

# --- 1. SINRIC PRO CREDENTIALS ---
APP_KEY = "1d207fc2-8a1c-4497-a849-7f26096adb90"
APP_SECRET = "d2a64475-8b47-48e9-a320-e717c433681d-51924ec6-9658-496e-a317-786b82b14a60"

LIGHT_ID = "6afcb9ed814fdde88964d140"
GARAGE_ID = "6afcb93a9ea140585caf7c5a"
ALARM_LAMP_ID = "6afce4e17d04ce9fd6551541"

# --- 2. HIVEMQ MQTT CONFIGURATION ---
MQTT_BROKER = "broker.hivemq.com"
MQTT_PORT = 1883
MQTT_PREFIX = "houssem/smarthome"

mqtt_client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)

# --- 3. SINRIC PRO DEVICE INSTANCES ---
main_light = SinricProLight(LIGHT_ID)
garage = SinricProGarageDoor(GARAGE_ID)
alarm_lamp = SinricProLight(ALARM_LAMP_ID)

# --- 4. GOOGLE ASSISTANT -> HIVEMQ CALLBACKS ---
async def on_light_power(state: bool) -> bool:
    payload = "ON" if state else "OFF"
    mqtt_client.publish(f"{MQTT_PREFIX}/light/power/set", payload)
    print(f"[Google Assistant] Main Light -> {payload}")
    return True

async def on_light_brightness(brightness: int) -> bool:
    mqtt_client.publish(f"{MQTT_PREFIX}/light/power/set", "ON")
    mqtt_client.publish(f"{MQTT_PREFIX}/light/mode/set", "MANUAL")
    mqtt_client.publish(f"{MQTT_PREFIX}/light/brightness/set", str(brightness))
    print(f"[Google Assistant] Main Light Brightness -> {brightness}%")
    return True

def parse_open_state(val) -> bool:
    if isinstance(val, dict):
        val = val.get("state", val.get("position", val.get("rangeValue", False)))
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val > 0
    return str(val).upper() in ("OPEN", "ON", "TRUE", "1")

async def handle_garage(*args, **kwargs) -> bool:
    raw = args[-1] if args else kwargs
    payload = "ON" if parse_open_state(raw) else "OFF"
    mqtt_client.publish(f"{MQTT_PREFIX}/garage/set", payload)
    print(f"[Google Assistant] Garage -> {payload}")
    return True

async def on_alarm_power(state: bool) -> bool:
    if not state:
        mqtt_client.publish(f"{MQTT_PREFIX}/alarm/set", "OFF")
    print(f"[Google Assistant] Alarm Lamp -> {'ON' if state else 'OFF'}")
    return True

main_light.on_power_state(on_light_power)
main_light.on_brightness(on_light_brightness)
alarm_lamp.on_power_state(on_alarm_power)

for m in dir(garage):
    if m.startswith("on_"):
        getattr(garage, m)(handle_garage)

# --- 5. HELPER TO SEND ALARM LAMP EVENT TO SINRIC PRO ---
async def push_alarm_to_sinric(triggered: bool):
    res = await alarm_lamp.send_power_state_event(triggered)
    print(f"[Sinric Pro SENT] alarm_lamp.send_power_state_event({triggered}) -> Response: {res}")

# --- 6. HIVEMQ -> SINRIC PRO EVENTS ---
main_loop = None
sinric_ready = False
last_alarm_state = None

def on_mqtt_connect(client, userdata, flags, reason_code, properties):
    print(f"Connected to HiveMQ ({MQTT_BROKER})!")
    client.subscribe(f"{MQTT_PREFIX}/light/power")
    client.subscribe(f"{MQTT_PREFIX}/light/brightness")
    client.subscribe(f"{MQTT_PREFIX}/garage")
    client.subscribe(f"{MQTT_PREFIX}/alarm")

def on_mqtt_message(client, userdata, msg):
    global last_alarm_state
    if main_loop is None or not sinric_ready:
        return

    topic = msg.topic
    payload = msg.payload.decode().strip().upper()

    try:
        # 1. Intrusion Alarm (TRIGGERED -> Turn Alarm Lamp ON in Google Home)
        if topic == f"{MQTT_PREFIX}/alarm":
            if msg.retain and last_alarm_state is None:
                last_alarm_state = (payload == "TRIGGERED")
                print(f"[Startup Sync] Initial alarm state: {payload}")
                return

            is_triggered = (payload == "TRIGGERED")
            if is_triggered != last_alarm_state:
                last_alarm_state = is_triggered
                print(f"[ALERT -> Google Home] Intrusion Alarm: {payload}")
                asyncio.run_coroutine_threadsafe(
                    push_alarm_to_sinric(is_triggered), main_loop
                )

        # 2. Sync Main Light & Garage state back to Google Home UI
        elif topic == f"{MQTT_PREFIX}/light/power" and hasattr(main_light, "send_power_state_event"):
            asyncio.run_coroutine_threadsafe(
                main_light.send_power_state_event(payload == "ON"), main_loop
            )
        elif topic == f"{MQTT_PREFIX}/light/brightness" and hasattr(main_light, "send_brightness_event"):
            asyncio.run_coroutine_threadsafe(
                main_light.send_brightness_event(int(payload)), main_loop
            )
        elif topic == f"{MQTT_PREFIX}/garage":
            if hasattr(garage, "send_door_state_event"):
                asyncio.run_coroutine_threadsafe(
                    garage.send_door_state_event("OPEN" if payload == "ON" else "CLOSED"), main_loop
                )
            elif hasattr(garage, "send_mode_state_event"):
                asyncio.run_coroutine_threadsafe(
                    garage.send_mode_state_event("OPEN" if payload == "ON" else "CLOSED"), main_loop
                )
    except Exception as e:
        print(f"[Sync Warning] {e}")

mqtt_client.on_connect = on_mqtt_connect
mqtt_client.on_message = on_mqtt_message

# --- 7. MAIN ASYNC ENTRYPOINT ---
async def main():
    global main_loop, sinric_ready
    main_loop = asyncio.get_running_loop()

    sinric = SinricPro()
    sinric.add(main_light)
    sinric.add(garage)
    sinric.add(alarm_lamp)

    config = SinricProConfig(app_key=APP_KEY, app_secret=APP_SECRET)
    await sinric.begin(config)
    sinric_ready = True
    print("SinricPro authenticated and ready!")

    mqtt_client.connect(MQTT_BROKER, MQTT_PORT, 60)
    mqtt_client.loop_start()

    while True:
        await asyncio.sleep(1)

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        mqtt_client.loop_stop()
        print("Bridge stopped.")