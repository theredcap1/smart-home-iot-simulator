# Changelog

All notable changes to this project. Versions are tagged in git (`git tag`),
so `git checkout v0.2.0` brings back any earlier version.

## [3.0.0] — IoT climate control, dashboard & CCTV (unreleased, branch `feat/iot-climate-ux`)
### Breaking
- **Temperature and humidity are no longer simulated.** They are `null` ("no data yet") until
  DHT11 telemetry arrives on `home/env/telemetry`, and change only when a message arrives.
  Telemetry with no valid numeric field is ignored with a console warning.
- **Garage shutter → electric blinds.** Topics `home/garage/shutter/{state,cmd}` are now
  `home/garage/blinds/{state,cmd}`; commands are `{"blinds":"open"|"close"}` or `{"position":0-100}`,
  states report `opening` / `closing` and then `open` / `closed` / `partial` with the position.
  Lambda `GarageShutter` → `GarageBlinds`.
- The temperature sensor is a **DHT11** (was DHT22).
- Seasons removed (Winter / Summer switch, snow, frost…). Day/night and rain remain.
- The simulator page keeps only quick controls; charts, logs, thresholds and settings moved
  to the new dashboard page.

### Added
- **Climate control**: two radiators and a wall AC unit (relays on GPIO 22 / 21, interlocked),
  `home/room/hvac/{cmd,state}`. The **Thermostat** Lambda switches them on the DHT11 reading with
  four thresholds (heat on / off, AC on / off). **Too hot** / **Too cold** requests on
  `home/room/comfort` turn the AC / radiators on (2 min in Auto mode); Manual mode and a forced
  mode on the dashboard. Glowing radiators, warm and cold air in 3D, clickable.
- **Simulated garden soil** (evaporation, sprinkler, rain) read by a soil-probe node every 3 s;
  click the soil bed in 3D to set it (slider, Dry out, Soak).
- **Dashboard page** (`dashboard.html`), connected to the simulator over a BroadcastChannel:
  KPI tiles, charts over 1 / 5 / 15 min / all with heating, cooling and valve bands, sensor
  statistics (last, min, avg, max, readings), duty cycles, water estimate, motion / intrusion /
  comfort counts, MQTT traffic per topic, logs, event log, data path and every control.
- **CCTV**: a simulated ESP32-CAM (192.168.1.60) on a pole in the front yard; on the dashboard,
  enter a camera IP / port / path and **Check camera**: the simulated IP streams the 3D view,
  other IPs open a real MJPEG stream (with clear errors when unreachable or blocked by https).
- **Arrow-key / WASD camera navigation** (Shift = faster); ignored while typing, never scrolls
  the page, takes over from camera-preset flights.
- **LDR light sensor** on the living-room ceiling (GPIO 34), `home/room/light/lux`.
- **Live TV dashboard** in the living room (status pills, clocks, readings, sparklines).
- **Real house on HiveMQ** (opt-in 🌐 button): MQTT over WebSocket to `wss://broker.hivemq.com:8884/mqtt`,
  topics `houssem/smarthome/…`. The 3D house mirrors the real lamp (power, mode, brightness, PWM),
  garage, curtains, alarm, detector and telemetry (fed to the thermostat); user actions are published
  to `…/set`. Simulated automations never move the real devices.
- **Window curtains** in the living room (`home/room/curtains/{cmd,state}`) and a **dimmable lamp**
  (manual brightness or auto PWM).
- Background-safe clock (Web Worker): the house keeps running while its tab is hidden.
- `tools/serve.py`: local server with a larger backlog and no caching (used by start.bat / start.sh).
- README **Hardware & MQTT reference** (ESP32 pin map, every topic) and `PINS` in config.

### Fixed / Changed (face recognition, FaceCam)
- **The simulated garage opens from FaceCam on the hosted site too**: the simulator reads FaceCam
  directly on `127.0.0.1:8090` (no `start.bat` bridge needed) and shows "FaceCam not reachable"
  when it is not running. It publishes FaceCam's smoothed `presence`, polled every 2 s.
- **Stable recognition**: faces turned away, blurred or too small are "unusable" (neither a match
  nor a mismatch); a presence tracker (2.5 s window, 3 hits, half the usable frames, mean
  similarity 0.50, 2 s grace) replaces the "3 consecutive frames" rule. The terminal prints
  presence changes, not every frame (`--verbose` for the old output).
- **Guided enrollment** (10 varied, sharp samples), `faces.bat` shows self-similarity,
  `calibrate.bat` suggests thresholds; defaults `det_thresh` 0.6, `min_face_px` 80.
- **ESP32 truth**: FaceCam tells a live board from a stale retained state (telemetry), checks that
  each command is echoed, and the dashboard shows "ESP32 offline" / "no answer".
- Auto-close is on by default (10 s); manual clicks and PIR motion no longer open the blinds
  while Face access is on.

### Added (garage access by face)
- Every 5 s the simulator reads FaceCam's recognition (camera bridge) and publishes the face on
  `home/garage/face`. The **FaceAccess** Lambda opens the garage and turns the LED lamp on for an
  allowed person, keeps the garage closed for denied / unknown faces, closes what it opened 20 s
  after the person leaves, and logs *granted* / *denied* events. Shown in 3D (label over the
  garage), as toasts and on the dashboard (access banner, *Face access* tile, recent events);
  forwarded to the real house when its link is on. New `home/room/light/cmd`.

### Added (dashboard & camera)
- **One camera system**: the simulated CCTV and the FaceCam face-recognition camera share the
  dashboard's *Camera* section. Type the camera's IP and press Connect: `tools/serve.py` finds the
  stream, starts FaceCam (`Hardware/IP camera`, unmodified) and the dashboard shows its annotated
  picture, the faces it recognises (similarity ring, allowed or not) and the known people. The
  camera is remembered and reconnected at the next start.
- **Dashboard look**: needle dials (temperature, humidity, light), percentage rings (soil, lamp,
  blinds, curtains), control-centre tiles with their state inside, calmer colours.

### Removed
- The simulated people: the resident walking in / out and the visitor at the garage, with their
  buttons. Motion now comes only from the PIRs' MQTT messages (real sensors or 🐞 Debug samples).
- The dashboard's *Actuators & activity* table.

### Changed
- **Friendlier UI.** Dashboard: section bar (Overview · Controls · Camera · Technical details),
  plain-language labels, on/off switches, labelled full-width sliders with thresholds under
  *Adjust…*, recent events as sentences, technical logs collapsed. Simulator: tiles for the house
  devices, *I'm too hot / too cold* buttons, a dismissible hint.
- The web app moved into `simulation/` (pages, css, js, legacy); start scripts and
  `npm start` serve that folder.
- **Deployment moved to Firebase Hosting** (`firebase.json`, `npm run deploy`,
  `npm run deploy:preview`, `npm run serve:firebase`). The GitHub Pages workflow and
  `.nojekyll` are removed.
- The 3D view fills the window height next to a narrow quick-control column.
- The living-room PIR moved to the wall beside the front door.

## [2.0.0] — Seasons
### Removed
- **Energy management (Group 2)**: power meters, kWh, air conditioner, the EnergyManager
  Lambda (motion light-on / inactivity light-off), the power topic, rules and chart.
  The living-room lamp stays as a plain manual switch.
- **Smoke monitoring**: smoke sensor, smoke alert, smoke detector and particles, Smoke / Clear air buttons.
- Heat-wave button (replaced by the seasons).

### Added
- **Winter / Summer** switch: outdoor climate per season (`SEASONS` in `config.js`);
  the room follows it (winter ≈ 12 °C / 35 %, summer ≈ 30 °C / 75 %), the soil dries
  slowly in winter and fast in summer.
- Comfort alerts with adjustable limits: too hot, too cold, too humid (SNS + `home/env/alert`).
- Separate temperature and humidity charts with their limit lines; outside temperature in the panel.
- Season visuals: snowfall, frosty lawn and soil, pale sky and no flowers in winter; strong sun in summer.

### Changed
- GitHub Pages deploy is started by hand (the repository is private for now).

## [1.1.0] — Deployment
- GitHub Pages workflow (`.github/workflows/deploy-pages.yml`), deploys on every push to `main`.
- `package.json` (`npm start`), `start.sh` for macOS/Linux, `.gitignore`, `.nojekyll`.

## [1.0.0] — Modular architecture
- Code split into layers matching the project architecture: `devices/` (ESP32 nodes),
  `cloud/` (IoT Core, IoT rules, Lambdas, Timestream/S3/DynamoDB/SNS, EventBridge), `scene/` (Three.js), `ui/`.
- Devices and Lambdas communicate only through MQTT topics (commands on `…/cmd`).
- Charts read only from the simulated Timestream, like Grafana.
- Debugging: 🐞 debug panel (live state, Lambda memory, step mode, manual MQTT publish),
  CloudWatch log tab, filterable logs, namespaced console logging, `window.app` handle.
- Fix: a manually opened garage shutter is no longer auto-closed by the motion logic.

## [0.2.0] — 3D house
- Single-file Three.js version: orbit / zoom, clickable lamp, AC, door, window, shutter, valve.
- Walking people, sprinkler, smoke, rain and AC particles, day/night, floating sensor labels, camera presets.

## [0.1.0] — 2D prototype
- Single-file SVG animation of the house, garden and garage.
- The four project groups: security, energy, environment, garden, plus the garage shutter on PIR.
- MQTT log, data-path diagram, Grafana-like charts.
