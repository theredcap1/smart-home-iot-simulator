# Smart Home IoT Simulator (3D)

Interactive 3D simulation of the M2 SDSI Cloud & IoT mini-project: a house with
a garden, a living room and a garage, with security & surveillance, climate
control (radiators + air conditioning), the smart garden, electric garage
blinds on PIR, a ceiling light sensor, a CCTV camera, the MQTT traffic, the
AWS pipeline and a Grafana-style dashboard.

The app has **two pages** served from the same site:

| Page | What it is |
|---|---|
| **`simulation/index.html` — 3D simulator** | The house and its cloud. Walk around the 3D scene, click devices, quick controls. It must stay open: it *is* the house. |
| **`simulation/dashboard.html` — dashboard** | A remote client of the simulator (like Grafana + a phone app): detailed statistics, charts, every automation setting, logs, and the CCTV viewer. Open it from the simulator's **📊 Dashboard** button; it connects by itself. |

**What is simulated and what is not.** Temperature and humidity come only from
the **DHT11** over MQTT (`home/env/telemetry`): they show "no data yet" until a
reading arrives (a real ESP32, or the 🐞 Debug panel's *Publish* form). The
**garden soil is simulated**: it dries out, gets wet when watered or when it
rains, and can be set by clicking the soil in 3D; the soil probe reports it
over MQTT like any sensor. Door/window contacts and the LDR react to the 3D
house by themselves. The **motion sensors (PIRs)** are real devices: motion
comes only from their MQTT messages (`home/room/motion`, `home/garage/motion`,
or the 🐞 Debug panel's samples).

## Features & controls

| Area | What you can do / see |
|---|---|
| **3D view** | Arrow keys / **WASD** glide the camera (Shift = faster) · drag to orbit · scroll to zoom · right-drag to pan · camera presets · Roof / Labels / Auto-rotate. Keys are ignored while typing and never scroll the page. |
| **Click in 3D** | Ceiling lamp, front door, window, radiators, AC unit, garage blinds, solenoid valve, **garden soil** (opens the soil-moisture control). |
| **Security (G1)** | Arm / disarm, door / window, motion sensors beside the front door and over the garage, intrusion → alert + event, flashing beacon. |
| **Climate control** | Two **radiators** and a wall **AC unit**. The Thermostat Lambda switches them on the DHT11 temperature: radiators ON below *heat-on* and OFF at *heat-off*, AC ON above *AC-on* and OFF at *AC-off* (hysteresis in between). **🥵 Too hot** turns the AC on, **🥶 Too cold** the radiators; in Auto mode such a request lasts 2 min, then the thresholds take over again. Manual mode and a forced Off / Heat / Cool are on the dashboard. |
| **Comfort alerts (G3)** | Too hot / too cold / too humid limits → SNS + `home/env/alert`. |
| **Light** | Manual lamp; the **LDR on the ceiling** reports lux (daylight, night, rain, window, lamp). |
| **Garden (G4)** | Simulated soil (evaporation, sprinkler, rain), probe every 3 s, Auto (Lambda) / Manual valve with open level and hysteresis. Click the soil bed in 3D: slider, *Dry out*, *Soak*. |
| **Garage** | **Electric venetian blinds**: slats tilt, then the stack rises into the headrail. Raised when the garage motion sensor reports motion, lowered again after N s without motion; any position from the dashboard. |
| **Camera & face recognition** | One camera system. With no address it shows the simulated CCTV camera in the front yard (3D view). Type **your camera's IP address** in the dashboard's *Camera* section and press **Connect**: the app finds the stream, starts the face-recognition service (FaceCam, `Hardware/IP camera`) on it and shows its live picture with face boxes, *who is in front of the camera* (similarity ring, allowed / not allowed) and the known people. See [Connect your own camera](#connect-your-own-camera-with-face-recognition). |
| **Dashboard** | Sections *Overview · Controls · Camera · History · Technical*. Overview: needle dials for temperature, humidity and light (colour zones follow your settings), percentage rings for garden soil, lamp, garage blinds and curtains, status cards for heating / cooling and security. Controls: control-centre tiles with their state written inside (lamp, curtains, alarm, door, window, sprinkler, auto climate, auto watering, blinds on motion, rain), rings + sliders for lamp, garden and blinds, thresholds under *Adjust…*. History: charts over 1 / 5 / 15 min or all, sensor summary, recent events in plain sentences. Technical (collapsed): MQTT and Lambda logs, traffic, data path, camera service log. |
| **Simulator panel** | Tiles for alarm, front door, window, lamp, curtains and garage blinds (tap to switch), climate readings with *I'm too hot / too cold*, garden soil and rain. |
| **TV** | The living-room TV shows a live mini dashboard (status pills, readings, sparklines). |
| **Simulation** | Day / Night, speed 1× / 3× / 8×, pause, 🐞 Debug panel. The house keeps running while its tab is in the background. |

## Real house: AWS IoT Core **and** HiveMQ at the same time

The 3D house keeps **two independent MQTT links** to the same real ESP32:

| Link | Broker / WebSocket | What it carries |
|---|---|---|
| AWS IoT Core | `wss://a12fkugdpokbuw-ats.iot.us-east-1.amazonaws.com/mqtt` | ESP32 telemetry on `home/telemetry` → simulation state, charts, alerts, thermostat |
| HiveMQ | `wss://broker.hivemq.com:8884/mqtt` | the same telemetry on `houssem/smarthome/telemetry`, plus retained device states and `/set` commands shared with Sinric / Google Home |

Click **🌐 Real house** in the simulator header (or *Connect* in the dashboard's
*Real house* card) to turn **both** links on or off together. They are on by
default and remembered in this browser. `?aws=1` / `?aws=0` and
`?hive=1` / `?hive=0` in the URL force each link individually.

| HiveMQ topic (`houssem/smarthome/…`) | Payload | In the 3D house |
|---|---|---|
| `light/power` | `ON` / `OFF` | living-room lamp |
| `light/mode` | `AUTO` / `MANUAL` | lamp mode: LED PWM from the LDR controller, or fixed brightness |
| `light/brightness` | `0`–`100` | lamp brightness in manual mode |
| `light/pwm` | `0`–`255` | lamp brightness in auto mode |
| `garage` | `ON` / `OFF` | garage electric blinds raised / lowered |
| `curtains` | `ON` / `OFF` | living-room window curtains open / closed |
| `alarm` | `TRIGGERED` / `STOPPED` | alarm, beacon, SNS intrusion notification |
| `detector` | `ON` / `OFF` | alarm system armed / disarmed |
| `telemetry` | `{"temp", "hum", "brightness_pct", "led_pwm"}` | becomes DHT11 telemetry (`home/env/telemetry`): panels, charts, alerts **and the thermostat** |

The retained HiveMQ states arrive as soon as you connect, so the scene matches
the real house. **Your own actions** (lamp, mode, brightness, garage blinds,
curtains, arm / disarm — from the 3D view, the panel or the dashboard) are sent
to **both** brokers: AWS `home/cmd/<target>` and HiveMQ
`houssem/smarthome/<device>/set` (e.g. `houssem/smarthome/garage/set` `ON`), so
Google Home and the simulation stay in sync. Simulated automations (garage PIR,
Lambdas) never move the real devices, and states received from the real house
are never echoed back. Broker traffic appears in the MQTT log as
`🌐 IN` / `🌐 SET`.

## Run it locally

| System | Command |
|---|---|
| Windows | double-click **`start.bat`** |
| macOS / Linux | `sh start.sh` |
| Any (Node.js) | `npm start` |

Then open `http://localhost:8080/` and click **📊 Dashboard** for the second page.
They serve the `simulation/` folder. Python 3 or Node.js is needed
(`tools/serve.py` is a small no-cache server).

Opening `simulation/index.html` directly does **not** work: browsers block ES modules on
`file://`. An internet connection is needed to load Three.js from the CDN.

### Connect your own camera (with face recognition)

The simulated CCTV and the FaceCam face-recognition camera are one system: the
dashboard's **Camera** section shows the simulated camera until you give it a
real one. Face recognition runs on your computer, so `start.bat` must be running
on the PC that has the camera. The Firebase site can then use it too (see below),
but only in a browser on that same PC.

**Once (first time only)**
1. Install Python 3.10+ ("Add to PATH").
2. Double-click **`Hardware/IP camera/setup.bat`**: it creates FaceCam's own
   Python environment; the face model (~125 MB) downloads on the first start.
3. Teach it who you are: **`Hardware/IP camera/enroll.bat --name YourName --allow`**
   while looking at the camera (5 samples). `faces.bat` lists / removes people.

**Every time**
1. On the phone: start the **IP camera** app (or any app / ESP32-CAM that serves
   an MJPEG stream) on the **same Wi-Fi** as the computer, and note the IP it shows
   (e.g. `192.168.1.3`).
2. Start the app with **`start.bat`** and open `http://localhost:8080/dashboard.html`.
3. *Camera* section → type the IP → **Connect**.

That's it: the app tries the usual addresses (`:8080/video`, `:8080/stream.mjpg`,
`:4747/video`, ESP32-CAM `:81/stream`, …), starts FaceCam on the one that answers,
and shows the live picture with face boxes and names. The camera is remembered:
the next `start.bat` reconnects it by itself. If your app uses an unusual address,
put the exact URL under *Advanced: exact stream URL*. **Use the simulated camera**
disconnects it.

**Garage access by face (automatic).** While the camera is connected, the
simulator reads FaceCam's recognition **every 5 seconds** and publishes the face
it sees on `home/garage/face`. The **FaceAccess** Lambda then decides:

| Who is in front of the camera | What happens |
|---|---|
| A known person marked *allowed* (`enroll.bat --allow`) | Garage blinds **open** and the **LED lamp turns on**; "🙂 Name — welcome" in 3D, a toast and the dashboard; event *granted* |
| A known person marked *deny*, or an unknown face | Garage **stays closed**; "⛔ Name — access denied" in 3D, a toast and the dashboard; event *denied* |
| Nobody (for 20 s after an allowed person) | The blinds the face opened close again |

The same decision for the same person is not repeated for 30 s. Turn it off
with the **Face access** tile on the dashboard. When the *Real house* link is
connected, the decision also reaches the real devices (`garage/set ON`,
`light/power/set ON`). Timings are `SIM.FACE_*` in `simulation/js/config.js`;
without a camera, the 🐞 Debug panel has *allowed face* / *unknown face* samples.

FaceCam's own garage switch (`garage.enabled` in `Hardware/IP camera/config.json`)
is separate, stays off by default, and the dashboard never changes it.
Troubleshooting: the *Technical → Camera service log* shows FaceCam's output, and
`Hardware/IP camera/README.md` covers firewall, Wi-Fi and recognition tuning.

How it works: `tools/serve.py` includes a small camera bridge
(`tools/facecam_bridge.py`, endpoints `/api/camera`) that only accepts requests
from this computer. It runs `Hardware/IP camera/.venv` → `python -m facecam --url <stream>`
without modifying anything in `Hardware/`; FaceCam serves the annotated stream on
`http://localhost:8090/stream.mjpg` and its live state on `/status.json`.

Face control of the garage blinds works from the hosted site too: keep `start.bat` running on the same PC. The simulator polls `GET /api/camera/face` once a second (the bridge also finds a FaceCam you started by hand with `run.bat`, and allows reads from localhost, this project's Firebase site — `smart-home-iot-simulator.web.app`, `.firebaseapp.com` and its preview channels — and `*.github.io`). An allowed face that appears in front of the camera opens the garage blinds by itself; an unknown or not-allowed face keeps them closed.

Browser notes for the hosted (https) site calling the bridge on `http://127.0.0.1:8080`:
- **Chrome / Edge**: work; newer versions ask once to *access devices on your local network* — click **Allow**.
- **Safari** blocks it (mixed content) and is not supported; **Firefox** may need you to allow it.
- A phone or another PC opening the hosted site cannot see your camera.

## Deploy on Firebase Hosting

The app is a static site (HTML + CSS + ES modules, no build step) deployed on
**Firebase Hosting**. `firebase.json` publishes the `simulation/` folder as-is;
both pages come from the same site, as they must (they talk through a
`BroadcastChannel`). HTML, JS and CSS are sent with `Cache-Control: no-cache`,
so visitors get a new version right after a deploy.

**Live site:** https://smart-home-iot-simulator.web.app (dashboard: `/dashboard.html`) ·
Firebase project `smart-home-iot-simulator` (set in `.firebaserc`).

**One-time setup on a new machine**: install the CLI and sign in with an
account that has access to the project: `npm install -g firebase-tools`, then
`firebase login`.

**Deploy**

| Command | What it does |
|---|---|
| `npm run deploy` | Publishes to production: `https://<project-id>.web.app` |
| `npm run deploy:preview` | Publishes to a temporary preview URL (expires after 7 days), to check before going live |
| `npm run serve:firebase` | Runs the Firebase Hosting emulator on `http://127.0.0.1:5000` with the same config |

To roll back, open **Firebase console → Hosting → Release history** and
restore an earlier release. All paths in the app are relative.

## Hardware & MQTT reference

### ESP32 pin map (ESP32 DevKit V1)

Analog sensors use **ADC1** pins only (ADC2 cannot be read while Wi-Fi is on).
The same map is in `PINS` in `simulation/js/config.js`.

| Device | Part | GPIO | Wiring notes |
|---|---|---|---|
| Living-room PIR (beside the front door) | HC-SR501 | **27** | Digital in; module on 5 V (VIN), its 3.3 V output is ESP32-safe |
| Garage PIR (driveway) | HC-SR501 | **26** | Digital in, as above |
| Front-door contact | Reed switch | **25** | `INPUT_PULLUP`, LOW = closed |
| Window contact | Reed switch | **33** | `INPUT_PULLUP`, LOW = closed |
| Temperature / humidity | **DHT11** | **4** | Data line with 10 kΩ pull-up to 3.3 V; 0–50 °C ±2 °C, 20–90 % RH, read every ≥ 1 s |
| Soil moisture | Capacitive probe v1.2 | **35** (ADC1_CH7) | Analog out → ADC; dry ≈ 3500, wet ≈ 1500 → 0–100 % |
| Ceiling light sensor | LDR (GL5528) + 10 kΩ divider | **34** (ADC1_CH6) | LDR to 3.3 V, 10 kΩ to GND, midpoint to GPIO 34 (input-only pin) |
| Living-room lamp | 1-channel relay module | **23** | Relay IN; lamp on the NO contact |
| **Radiators (central heating)** | Relay module | **22** | Switches the zone valve / boiler call; never on together with the AC (firmware interlock) |
| **Air conditioning** | Relay module (or IR LED) | **21** | Dry-contact input of the AC unit |
| Garden solenoid valve | Relay + 12 V solenoid | **18** | Relay IN; flyback diode across the coil |
| **Garage blinds motor** | DRV8833 / L298N + DC gear motor | **16** (IN1), **17** (IN2) | IN1 high = raise, IN2 high = lower, both low = stop |
| Alarm buzzer | Active buzzer | **19** | Through an NPN transistor |
| Status LED | On-board LED | **2** | Blinks on MQTT activity |
| **Camera** | Phone *IP camera* app or ESP32-CAM | — | Wi-Fi MJPEG stream (e.g. `http://<ip>:8080/video`, ESP32-CAM `http://<ip>:81/stream`), face recognition by FaceCam on the PC; simulated one at `192.168.1.60` |

### MQTT topics

↑ = device → cloud (telemetry / state / request), ↓ = cloud → device (command).
All payloads are JSON.

| Topic | Dir | Payload schema | Producer | Consumers (IoT rule → target) |
|---|---|---|---|---|
| `home/room/motion` | ↑ | `{"motion": true}` | Security node, living-room PIR (at most every 3 s) | `StoreMotion` → Timestream `roomMotion` |
| `home/garage/motion` | ↑ | `{"motion": true}` | Security node, garage PIR | `GarageMotion` → Lambda **GarageBlinds**.onMotion; `StoreMotion` → Timestream `garageMotion` |
| `home/security/door` | ↑ | `{"door": "open" \| "closed"}` | Security node, door reed switch | `SecurityAudit` → DynamoDB SecurityEvents |
| `home/security/window` | ↑ | `{"window": "open" \| "closed"}` | Security node, window reed switch | `SecurityAudit` → DynamoDB |
| `home/security/mode` | ↑ | `{"armed": boolean}` | Security node (keypad / panel) | `SecurityAudit` → DynamoDB |
| `home/security/intrusion` | ↑ | `{"intrusion": true, "source": string}` | Security node, when armed and a sensor trips | `IntrusionAlert` → Lambda **IntrusionHandler** (SNS + DynamoDB) |
| `home/room/light/state` | ↑ | `{"light": "on" \| "off", "mode": "manual" \| "auto", "brightness": 0–100}` | Light node (relay + dimmer) | HiveMQ bridge (→ `light/*/set` when you change it) |
| `home/room/curtains/cmd` | ↓ | `{"curtains": "open" \| "close"}` | debug console | Curtain node |
| `home/room/curtains/state` | ↑ | `{"curtains": "opening" \| "closing", "source"}` | Curtain node | HiveMQ bridge (→ `curtains/set`) |
| `home/room/light/lux` | ↑ | `{"lux": number ≥ 0, "raw": 0–4095}` | LDR node (every 5 s, and at once on a > 20 % change) | `ShadowLight` → shadow; `StoreLight` → Timestream `lux` + S3 |
| `home/env/telemetry` | ↑ | `{"temperature": number (°C), "humidity": number (%)}` (either may be omitted) | **DHT11** node (real sensor / debug console) | `ShadowEnvironment` → shadow; `StoreEnvironment` → Timestream + S3; `EnvironmentAlerts` → Lambda **EnvironmentAlerts**; `Thermostat` → Lambda **Thermostat**.onTelemetry |
| `home/env/alert` | ↓ | `{"alert": "hot" \| "cold" \| "humid", "value", "limit"}` | Lambda **EnvironmentAlerts** | ESP32 buzzer / display |
| `home/room/comfort` | ↑ | `{"request": "too_hot" \| "too_cold" \| "mode" \| "auto", "mode"?: "off" \| "heat" \| "cool", "from": "app"}` | User (simulator / dashboard buttons, 3D clicks — the phone app in real life) | `ComfortRequest` → Lambda **Thermostat**.onComfort (+ DynamoDB ComfortRequests) |
| `home/room/hvac/cmd` | ↓ | `{"mode": "off" \| "heat" \| "cool", "source"}` | Lambda **Thermostat** | HVAC node (heating + AC relays) |
| `home/room/hvac/state` | ↑ | `{"mode", "heating": bool, "cooling": bool, "source"}` | HVAC node (at boot and on every change) | `StoreHvac` → Timestream `heating`, `cooling` (duty cycles, chart bands) |
| `home/garden/soil` | ↑ | `{"moisture": 0–100, "raw": 0–4095}` | Soil probe node (every 3 s, and at once on a ≥ 2-point change) | `ShadowSoil` → shadow; `StoreSoil` → Timestream + S3; `SoilTrigger` → Lambda **GardenIrrigation**.onSoil |
| `home/garden/valve/cmd` | ↓ | `{"valve": "open" \| "close"}` | Lambda **GardenIrrigation** (scheduled every 10 s ≈ 1 h, or on soil message) | Garden node, valve relay |
| `home/garden/valve/state` | ↑ | `{"valve": "open" \| "closed", "source": "boot" \| "manual" \| "cmd"}` | Garden node | `StoreValve` → Timestream `valve` |
| `home/garage/blinds/cmd` | ↓ | `{"blinds": "open" \| "close", "source"?: "face"}` or `{"position": 0–100}` | Lambda **GarageBlinds** (motion / auto-close), Lambda **FaceAccess**, dashboard, debug console | Garage node, blinds motor |
| `home/garage/face` | ↑ | `{"name", "known": bool, "allowed": bool, "similarity": 0–1}` | Garage camera (FaceCam recognition, read every 5 s) | `FaceAccess` → Lambda **FaceAccess** (open + light, or deny; DynamoDB AccessEvents) |
| `home/room/light/cmd` | ↓ | `{"light": "on" \| "off", "source"?}` | Lambda **FaceAccess** | Light node |
| `home/garage/blinds/state` | ↑ | start: `{"blinds": "opening" \| "closing", "position", "target", "source"}` · stop: `{"blinds": "open" \| "closed" \| "partial", "position", "source"}` | Garage node | `BlindsState` → Lambda **GarageBlinds**.onBlindsState; `StoreBlinds` → Timestream `blinds` (final position) |
| `$aws/things/esp32-home/shadow/update` | ↑ | `{"state": {"reported": {"online": true}}}` | ESP32 at boot | — |

Telemetry rules reject messages without a valid numeric field (console
warning), so a malformed message never reaches the shadow, charts or alerts.

> **Breaking changes in 3.0:** the garage topics `home/garage/shutter/{state,cmd}`
> (key `"shutter"`) are now `home/garage/blinds/{state,cmd}` (keys `"blinds"` /
> `"position"`); the temperature sensor is a DHT11; new climate topics
> `home/room/comfort` and `home/room/hvac/{cmd,state}`.

## Versions

History is kept in git, one commit per step, with tags for each version
(see [CHANGELOG.md](CHANGELOG.md)):

```bash
git log --oneline --graph     # the evolution of the app
git checkout v0.2.0           # look at an older version (git checkout main to come back)
```

## Architecture

The code follows the same layers as the project architecture. Layers only talk
through MQTT messages and the event bus, never by calling each other's UI.

```
 3D clicks / keyboard / quick panel            dashboard.html (another tab)
          │                                         │ action / cctv requests
          ▼                                         ▼
     actions.js ◄──────────────────────────── net/host.js ── BroadcastChannel ──► mirrors, charts, stats, CCTV
          │                                         ▲ snapshots, MQTT, logs, Timestream rows, CCTV frames
          ▼
     devices/*  (ESP32 nodes)  ◄── world/* (rain, simulated soil)              DHT11 / 🐞 debug publish
          │  publish(topic, payload)                                                  │
          ▼                                                                           ▼
   cloud/iotCore.js  (AWS IoT Core = MQTT broker) ◄───────────────────────────────────┘
          │  topic filter match
          ▼
   cloud/iotRules.js  ──► shadow (state.js) / Timestream / S3 / DynamoDB
          │
          ▼
   cloud/lambdas/*  ──► SNS toasts, MQTT commands (…/cmd) ──► devices/* actuators
```

Every simulated second (`simulation/js/main.js`):
`tickWeather()` → `tickSoil()` → `tickDevices()` (LDR, soil probe publish) → `runSchedules()` (EventBridge Lambdas) → UI renders.
The clock beats from a Web Worker (`core/timers.js`) so a background tab is not slowed down.

## File structure

```
README.md               this file
start.bat / start.sh    local web server (Windows / macOS-Linux) → tools/serve.py
package.json            npm start
CHANGELOG.md            version history
firebase.json           Firebase Hosting config (publishes simulation/)
tools/serve.py          local web server (big listen backlog, no cache) + camera bridge
tools/facecam_bridge.py camera IP → finds the stream → starts FaceCam (Hardware/IP camera)
simulation/             the web app = the published site
  index.html            3D simulator page (layout only)
  dashboard.html        dashboard page (layout only)
  css/styles.css        shared styles; css/dashboard.css: dashboard layout
  js/
    main.js             simulator bootstrap + wiring order (read this first)
    config.js           timings, thresholds, soil model, CCTV, ESP32 PINS, ALL MQTT topics
    actions.js          every user action (buttons, 3D clicks and the dashboard call these)
    core/
      state.js          single state object (= device shadow)
      bus.js            in-app event bus (tick, mqtt:message, sns, flow…)
      clock.js          simulation clock: tick (1 s), physics (30 ms), step()
      timers.js         background-safe intervals (Web Worker)
      logger.js         namespaced console logging (?debug=…)
      format.js         small formatting helpers
    world/
      weather.js        rain
      soil.js           simulated garden soil (evaporation, sprinkler, rain)
    devices/            one file per ESP32 node
      securityNode.js   G1: room PIR, garage PIR, door & window contacts, intrusion
      lightNode.js      living-room lamp relay (manual)
      ldrNode.js        ceiling LDR light sensor (lux from the scene)
      hvacNode.js       radiators + AC relays (interlocked)
      curtainNode.js    living-room window curtains motor
      soilNode.js       G4: soil-moisture probe
      gardenNode.js     G4: solenoid valve actuator
      garageNode.js     garage electric blinds motor
    cloud/              simulated AWS
      iotCore.js        MQTT broker (publish / subscribe with + and #, per-topic counts)
      iotRules.js       IoT rules: topic → shadow / storage / Lambda   ← start here when a message "does nothing"
      scheduler.js      EventBridge schedules
      storage.js        Timestream, S3, DynamoDB, SNS
      lambdas/
        runtime.js      defineLambda(): memory, CloudWatch logs, commands
        securityLambda.js G1 intrusion → SNS + DynamoDB
        environmentLambda.js too hot / too cold / too humid alerts
        thermostatLambda.js  radiators / AC thresholds + too hot / too cold requests
        gardenLambda.js G4 open below threshold, close when wet enough
        garageLambda.js garage PIR → raise the blinds, auto-lower
    net/
      protocol.js       simulator ↔ dashboard message types
      host.js           simulator side: forwards events, runs actions, streams the CCTV
      hivemq.js         real-house link 1: AWS IoT Core — telemetry (home/telemetry) + commands
      hiveBridge.js     real-house link 2: HiveMQ — states + …/set commands (Sinric / Google Home)
      awsTelemetry.js   applies real telemetry to state / history honestly per link
    scene/              Three.js (only READS the state)
      index.js          builds the parts, render loop, scene API (captureCctv…)
      setup.js          renderer, camera, controls, lights
      builders.js       mesh helpers + clickable registry
      layout.js         shared 3D positions (sensors, radiators, AC, CCTV…)
      house.js garage.js garden.js
      climate.js        radiators, AC unit, warm / cold air
      cctv.js           CCTV camera on its pole + frame capture
      curtains.js       window curtains (fabric panels on a rod)
      tvDashboard.js    live dashboard canvas on the living-room TV
      effects.js        day/night sky, water, rain, Wi-Fi rings, alarm beacon
      labels.js         floating sensor read-outs
      interaction.js    hover / click picking
      keyboardNav.js    arrow-key / WASD camera navigation
      cameras.js        camera presets
    ui/                 simulator page UI (+ modules shared with the dashboard)
      index.js          UI entry point
      panels.js         quick-control panels (render only)
      controls.js       button → action wiring
      soilControl.js    soil-moisture control opened from the 3D garden
      describe.js       status texts shared by both pages
      charts.js         time-window Grafana-like charts from Timestream (dashboard)
      consoles.js       MQTT + CloudWatch log tabs with filter (dashboard)
      notifications.js  toasts, event log, data-path flashes
      debugPanel.js     🐞 debug drawer (sample telemetry presets)
      dom.js            DOM helpers
    dashboard/
      main.js           dashboard bootstrap
      link.js           connection to the simulator; local mirrors of shadow / Timestream / DynamoDB
      stats.js          last / min / avg / max over a time window
      view.js           KPI tiles, tables, control values
      controls.js       dashboard controls → simulator actions
      cctv.js           camera section: simulated CCTV or your camera + face recognition
      widgets.js        needle dials and percentage rings (SVG)
  legacy/               the earlier single-file versions (2D and 3D)
```

## Debugging

| Tool | How |
|---|---|
| **🐞 Debug panel** | Header button or the <kbd>`</kbd> key. Live state, Lambda memory, MQTT subscriptions, IoT rules, storage sizes. |
| **Send telemetry** | Debug panel → *Publish an MQTT message*: pick a sample (comfortable / hot & humid / cold / chilly → radiators / warm → AC, LDR…) or type any topic and JSON. |
| **Step mode** | In the debug panel, **⏭ Step 1 s** pauses and advances exactly one simulated second. |
| **MQTT / CloudWatch tabs** | On the dashboard. Filter box matches topics, Lambda names, payload text. CloudWatch shows each Lambda decision (e.g. `Thermostat: reading 16 °C → {"mode":"heat"}`). |
| **Console logs** | Add `?debug=mqtt,lambda` to the URL, or `app.setDebug('*')` in the F12 console. Namespaces: `mqtt`, `rule`, `lambda:<Name>`, `device:<node>`, `net:host`, `net:dashboard`, `scene:click`, `bus`. |
| **Console handle** | Simulator: `app.state`, `app.actions.tooCold()`, `app.iot.publish('home/env/telemetry', {temperature: 16})`, `app.lambdas.Thermostat.memory`, `app.storage.timestream.series('heating')`, `app.scene.captureCctv()`, `app.step()`. Dashboard: `dashboard.link` (online, host, counts). |
| **Isolated errors** | A crash in one bus handler, MQTT subscriber or Lambda is logged with its name and does not stop the others. A missing HTML id throws `#id not found in index.html`. |

### Where to look

- Button does nothing → `ui/controls.js` / `dashboard/controls.js` (wiring) then `actions.js`.
- 🌐 Real house stays "connecting…" → no internet / a firewall blocking port 8884; nothing changes in 3D → check the prefix and that the real devices publish (MQTT log, `🌐 IN` lines).
- Dashboard says "Simulator offline" → the 3D simulator tab is closed or on another site/port; both pages must come from the same address.
- Device does not react to a command → `devices/<node>.js` `init()` subscription, check the topic in `config.js`.
- Message published but no effect → `cloud/iotRules.js` (also look for a "no valid numeric fields" warning), then the CloudWatch tab.
- Radiators / AC do not switch → CloudWatch `Thermostat`: no DHT11 reading yet, Manual mode, or a too hot / too cold request still active.
- Panel shows "—" / chart says "No data yet" → no telemetry received on that topic yet; publish one from the debug panel.
- Camera says "No camera stream found" → phone app not started, phone on another Wi-Fi, wrong IP, or an unusual address (use *Advanced: exact stream URL*).
- Camera says "needs start.bat" → you are on the hosted site; face recognition only runs when the app is started on your computer.
- Garage access says "Camera bridge not reachable" on the hosted site → `start.bat` not running on this PC, the Chrome/Edge *local network access* prompt was blocked (re-allow it in the site settings), or you are using Safari.
- Camera says "setup needed" → run `Hardware/IP camera/setup.bat` once.
- Something looks wrong in 3D but the panels are right → `scene/<part>.js` `update()`.
- Tuning (thresholds, periods, soil model, LDR model, pins) → `config.js`.
