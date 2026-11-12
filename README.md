# Smart Home IoT Simulator (3D)

Interactive 3D simulation of the M2 SDSI Cloud & IoT mini-project: a house with
a garden, a living room and a garage, with security & surveillance,
environmental monitoring, the smart garden, the garage curtain on PIR, a
ceiling light sensor, the MQTT traffic, the AWS pipeline and Grafana-style
dashboards.

**Climate is IoT-managed, not simulated.** Temperature, humidity and soil
moisture never change on their own: they show "no data yet" until a sensor
publishes on `home/env/telemetry` or `home/garden/soil` (a real ESP32, or the
🐞 Debug panel's *Publish* form with its sample messages). The sensors that
watch the 3D world (PIRs, door/window contacts, LDR) publish by themselves.

## Features & controls

| Area | What you can do / see |
|---|---|
| **3D view** | Arrow keys / **WASD** glide the camera across the floor (Shift = faster) · drag to orbit · scroll to zoom · right-drag to pan · camera presets (Overview, Garden, Room, Garage) · Roof / Labels / Auto-rotate toggles. Keys are ignored while typing in a field and never scroll the page. |
| **Click in 3D** | Ceiling lamp, front door, window, garage curtain, solenoid valve. |
| **Security (G1)** | Arm / disarm, open door / window, a person entering / leaving (PIR beside the front door), intrusion → SNS toast + DynamoDB event log, flashing beacon. |
| **Room light & LDR** | Manual lamp switch. The **LDR on the ceiling** reports lux (daylight, night, rain, open window, lamp) on `home/room/light/lux`. |
| **Environment (G3)** | Last DHT22 reading + its age, comfort status, adjustable limits for too hot / too cold / too humid (SNS alerts). |
| **Garden (G4)** | Last soil reading, Auto (Lambda) / Manual valve, open threshold, visual-only rain. |
| **Garage** | Fabric **curtain** on a rod, opened by the garage PIR (auto-close after 10 s) or by hand / click / MQTT. |
| **TV** | The living-room TV shows a live mini dashboard: status pills, clocks, latest readings, temperature and lux sparklines. |
| **Dashboards** | Time-based charts (last 180 s) for temperature, humidity, soil + valve; MQTT and CloudWatch logs; data-path diagram. |
| **Simulation** | Day / Night (visual), speed 1× / 3× / 8×, pause, 🐞 Debug panel. |

## Run it locally

| System | Command |
|---|---|
| Windows | double-click **`start.bat`** |
| macOS / Linux | `sh start.sh` |
| Any (Node.js) | `npm start` |

Then open `http://localhost:8080/`. Python 3 or Node.js is needed.

Opening `index.html` directly does **not** work: browsers block ES modules on
`file://`. An internet connection is needed to load Three.js from the CDN.

## Deploy on the web

The app is a static site (HTML + CSS + ES modules, no build step), so any
static host works.

**GitHub Pages (already configured)**
1. On GitHub: **Settings → Pages → Source: GitHub Actions**
   (on a free plan the repository must be public for Pages to work).
2. **Actions → Deploy to GitHub Pages → Run workflow** publishes the site at
   `https://<you>.github.io/smart-home-iot-simulator/`. To deploy on every push
   instead, add a `push` trigger in `.github/workflows/deploy-pages.yml`.

**Netlify / Vercel / Cloudflare Pages**: import the repository, leave the build
command empty and set the publish directory to the repository root.

All paths in the app are relative, so it works under a sub-path too.

## Hardware & MQTT reference

### ESP32 pin map (ESP32 DevKit V1)

Analog sensors use **ADC1** pins only (ADC2 cannot be read while Wi-Fi is on).
The same map is in `PINS` in `js/config.js`.

| Device | Part | GPIO | Wiring notes |
|---|---|---|---|
| Living-room PIR (beside the front door) | HC-SR501 | **27** | Digital in; module on 5 V (VIN), its 3.3 V output is ESP32-safe |
| Garage PIR (driveway) | HC-SR501 | **26** | Digital in, as above |
| Front-door contact | Reed switch | **25** | `INPUT_PULLUP`, LOW = closed |
| Window contact | Reed switch | **33** | `INPUT_PULLUP`, LOW = closed |
| Temperature / humidity | DHT22 (AM2302) | **4** | Data line with 10 kΩ pull-up to 3.3 V |
| Soil moisture | Capacitive probe v1.2 | **35** (ADC1_CH7) | Analog out → ADC, calibrate dry/wet to 0–100 % |
| **Ceiling light sensor** | **LDR (GL5528) + 10 kΩ divider** | **34** (ADC1_CH6) | LDR to 3.3 V, 10 kΩ to GND, midpoint to GPIO 34 (input-only pin) |
| Living-room lamp | 1-channel relay module | **23** | Relay IN; lamp on the NO contact |
| Garden solenoid valve | Relay + 12 V solenoid | **18** | Relay IN; flyback diode across the coil |
| Garage curtain motor | DRV8833 / L298N + DC gear motor | **16** (IN1), **17** (IN2) | IN1 high = open, IN2 high = close, both low = stop |
| Alarm buzzer | Active buzzer | **19** | Through an NPN transistor |
| Status LED | On-board LED | **2** | Blinks on MQTT activity |

### MQTT topics

↑ = device → cloud (telemetry / state), ↓ = cloud → device (command).
All payloads are JSON.

| Topic | Dir | Payload schema | Producer | Consumers (IoT rule → target) |
|---|---|---|---|---|
| `home/room/motion` | ↑ | `{"motion": true}` | Security node, living-room PIR (at most every 3 s) | — (MQTT log; the node raises the intrusion itself when armed) |
| `home/garage/motion` | ↑ | `{"motion": true}` | Security node, garage PIR | `GarageMotion` → Lambda **GarageCurtain**.onMotion |
| `home/security/door` | ↑ | `{"door": "open" \| "closed"}` | Security node, door reed switch | `SecurityAudit` → DynamoDB SecurityEvents |
| `home/security/window` | ↑ | `{"window": "open" \| "closed"}` | Security node, window reed switch | `SecurityAudit` → DynamoDB |
| `home/security/mode` | ↑ | `{"armed": boolean}` | Security node (keypad / panel) | `SecurityAudit` → DynamoDB |
| `home/security/intrusion` | ↑ | `{"intrusion": true, "source": string}` | Security node, when armed and a sensor trips | `IntrusionAlert` → Lambda **IntrusionHandler** (SNS + DynamoDB) |
| `home/room/light/state` | ↑ | `{"light": "on" \| "off"}` | Light node (relay) | — (MQTT log) |
| `home/room/light/lux` | ↑ | `{"lux": number ≥ 0, "raw": 0–4095}` | **LDR node** (every 5 s, and at once on a > 20 % change) | `ShadowLight` → shadow `room.lux`; `StoreLight` → Timestream `lux` + S3 |
| `home/env/telemetry` | ↑ | `{"temperature": number (°C), "humidity": number (%)}` (either may be omitted) | DHT22 node (real sensor / debug console) | `ShadowEnvironment` → shadow; `StoreEnvironment` → Timestream + S3; `EnvironmentAlerts` → Lambda **EnvironmentAlerts** |
| `home/env/alert` | ↓ | `{"alert": "hot" \| "cold" \| "humid", "value": number, "limit": number}` | Lambda **EnvironmentAlerts** | ESP32 buzzer / display |
| `home/garden/soil` | ↑ | `{"moisture": number 0–100}` | Soil probe node (real sensor / debug console) | `ShadowSoil` → shadow; `StoreSoil` → Timestream + S3; `SoilTrigger` → Lambda **GardenIrrigation**.onSoil |
| `home/garden/valve/cmd` | ↓ | `{"valve": "open" \| "close"}` | Lambda **GardenIrrigation** (scheduled every 10 s ≈ 1 h, or on soil message) | Garden node, valve relay |
| `home/garden/valve/state` | ↑ | `{"valve": "open" \| "closed", "source": "boot" \| "manual" \| "cmd"}` | Garden node | `StoreValve` → Timestream `valve` (chart bands) |
| `home/garage/curtain/cmd` | ↓ | `{"curtain": "open" \| "close"}` | Lambda **GarageCurtain** (motion / auto-close) or debug console | Garage node, curtain motor |
| `home/garage/curtain/state` | ↑ | `{"curtain": "opening" \| "closing", "source": "manual" \| "cmd"}` | Garage node | `CurtainState` → Lambda **GarageCurtain**.onCurtainState |
| `$aws/things/esp32-home/shadow/update` | ↑ | `{"state": {"reported": {"online": true}}}` | ESP32 at boot | — |

Telemetry rules reject messages without a valid numeric field (console
warning), so a malformed message never reaches the shadow, charts or alerts.

> **Breaking change in 3.0:** the garage topics were `home/garage/shutter/{state,cmd}`
> with a `"shutter"` key; they are now `home/garage/curtain/{state,cmd}` with `"curtain"`.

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
 UI buttons / 3D clicks / keyboard
          │
          ▼
     actions.js ───────────► devices/*  (ESP32 nodes, "Wokwi")      external sensors / 🐞 debug publish
                                 │  publish(topic, payload)                 │
                                 ▼                                          ▼
                          cloud/iotCore.js  (AWS IoT Core = MQTT broker) ◄──┘
                                 │  topic filter match
                                 ▼
                          cloud/iotRules.js  ──► shadow (state.js) / Timestream / S3 / DynamoDB
                                 │                        │
                                 ▼                        ▼
                          cloud/lambdas/*        ui/charts.js, TV dashboard (read Timestream)
                           │         │
                    SNS toast   MQTT command (…/cmd) ──► devices/* actuators
```

Every simulated second (`js/main.js`):
`tickPeople()` → `tickWeather()` → `tickDevices()` (PIRs, contacts, LDR publish) → `runSchedules()` (EventBridge Lambdas) → UI renders.

## File structure

```
index.html              page layout (no logic)
start.bat / start.sh    local web server (Windows / macOS-Linux)
package.json            npm start
CHANGELOG.md            version history
.github/workflows/      GitHub Pages deployment
css/styles.css          all styles
js/
  main.js               bootstrap + wiring order (read this first)
  config.js             timings, thresholds, ESP32 PINS, ALL MQTT topics
  actions.js            every user action (buttons and 3D clicks call these)
  core/
    state.js            single state object (= device shadow); climate values null until telemetry
    bus.js              in-app event bus (tick, mqtt:message, sns, flow…)
    clock.js            simulation clock: tick (1 s), physics (30 ms), step()
    logger.js           namespaced console logging (?debug=…)
    format.js           small formatting helpers
  world/
    people.js           resident & visitor positions/paths (read by the PIRs)
    weather.js          visual rain (never changes sensor values)
  devices/              one file per ESP32 node
    securityNode.js     G1: room PIR, garage PIR, door & window contacts, intrusion
    lightNode.js        living-room lamp relay (manual)
    ldrNode.js          ceiling LDR light sensor (lux from the scene)
    gardenNode.js       G4: solenoid valve actuator
    garageNode.js       garage curtain motor
  cloud/                simulated AWS
    iotCore.js          MQTT broker (publish / subscribe with + and #)
    iotRules.js         IoT rules: topic → shadow / storage / Lambda   ← start here when a message "does nothing"
    scheduler.js        EventBridge schedules
    storage.js          Timestream, S3, DynamoDB, SNS
    lambdas/
      runtime.js        defineLambda(): memory, CloudWatch logs, commands
      securityLambda.js G1 intrusion → SNS + DynamoDB
      environmentLambda.js G3 too hot / too cold / too humid alerts
      gardenLambda.js   G4 open below threshold, close when wet enough ("no data yet" safe)
      garageLambda.js   garage PIR → open curtain, auto-close
  scene/                Three.js (only READS the state)
    index.js            builds the parts, render loop, scene API
    setup.js            renderer, camera, controls, lights
    builders.js         mesh helpers + clickable registry
    layout.js           shared 3D positions (sensors, PIR, LDR…)
    house.js garage.js garden.js people.js
    tvDashboard.js      live dashboard canvas on the living-room TV
    effects.js          day/night sky, water, rain, Wi-Fi rings, alarm beacon
    labels.js           floating sensor read-outs
    interaction.js      hover / click picking
    keyboardNav.js      arrow-key / WASD camera navigation
    cameras.js          camera presets
  ui/
    index.js            UI entry point
    panels.js           side panels (render only)
    controls.js         button → action wiring
    charts.js           time-based Grafana-like charts from Timestream
    consoles.js         MQTT + CloudWatch log tabs with filter
    notifications.js    toasts, security event log, data-path flashes
    debugPanel.js       🐞 debug drawer (sample telemetry presets)
    dom.js              DOM helpers
legacy/                 the earlier single-file versions (2D and 3D)
```

## Debugging

| Tool | How |
|---|---|
| **🐞 Debug panel** | Header button or the <kbd>`</kbd> key. Live state, Lambda memory, MQTT subscriptions, IoT rules, storage sizes. |
| **Send telemetry** | Debug panel → *Publish an MQTT message*: pick a sample (comfortable / hot & humid / cold room, dry / wet soil, LDR…) or type any topic and JSON. |
| **Step mode** | In the debug panel, **⏭ Step 1 s** pauses and advances exactly one simulated second. |
| **MQTT / CloudWatch tabs** | Under the charts. Filter box matches topics, Lambda names, payload text. CloudWatch shows each Lambda decision. |
| **Console logs** | Add `?debug=mqtt,lambda` to the URL, or `app.setDebug('*')` in the F12 console. Namespaces: `mqtt`, `rule`, `lambda:<Name>`, `device:<node>`, `scene:click`, `bus`. |
| **Console handle** | Type `app` in the F12 console: `app.state`, `app.actions.toggleDoor()`, `app.iot.publish('home/env/telemetry', {temperature: 25})`, `app.lambdas.GardenIrrigation.memory`, `app.storage.timestream.series('lux')`, `app.scene.tvCanvas`, `app.step()`. |
| **Isolated errors** | A crash in one bus handler, MQTT subscriber or Lambda is logged with its name and does not stop the others. A missing HTML id throws `#id not found in index.html`. |

### Where to look

- Button does nothing → `ui/controls.js` (wiring) then `actions.js`.
- Device does not react to a command → `devices/<node>.js` `init()` subscription, check the topic in `config.js`.
- Message published but no effect → `cloud/iotRules.js` (also look for a "no valid numeric fields" warning), then the CloudWatch tab.
- Panel shows "—" / chart says "No data yet" → no telemetry received on that topic yet; publish one from the debug panel.
- Something looks wrong in 3D but the panels are right → `scene/<part>.js` `update()`.
- Tuning (thresholds, periods, LDR model, pins) → `config.js` and `devices/ldrNode.js`.
