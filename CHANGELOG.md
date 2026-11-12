# Changelog

All notable changes to this project. Versions are tagged in git (`git tag`),
so `git checkout v0.2.0` brings back any earlier version.

## [3.0.0] — IoT-managed climate & UX (unreleased, branch `feat/iot-climate-ux`)
### Breaking
- **Climate is no longer simulated.** Temperature, humidity and soil moisture are `null`
  ("no data yet") until telemetry arrives on `home/env/telemetry` / `home/garden/soil`,
  and change only when a message arrives. New IoT rules write them into the device shadow;
  telemetry with no valid numeric field is ignored with a console warning.
- **Garage shutter → curtain.** Topics `home/garage/shutter/{state,cmd}` are now
  `home/garage/curtain/{state,cmd}`, payload key `"shutter"` → `"curtain"`; Lambda
  `GarageShutter` → `GarageCurtain`.
- Seasons removed (Winter / Summer switch, `SEASONS` / `CLIMATE` config, snow / frost /
  flowers / season sky). Day/night and rain remain, as visual effects only.

### Added
- **Arrow-key / WASD camera navigation** (Shift = faster); ignored while typing, never
  scrolls the page, takes over from camera-preset flights.
- **LDR light sensor** on the living-room ceiling (GPIO 34): lux derived from daylight, night,
  rain, window and lamp, published on `home/room/light/lux`, stored in Timestream, shown in
  the panel and as a 3D label.
- **Live TV dashboard** in the living room (status pills, clocks, readings, sparklines),
  drawn from app data at 2.5 Hz on a glowing screen.
- Garage **curtain** with fabric folds that slide and gather when opening.
- Time-based charts with a "No data yet" state; panels show the age of the last reading.
- Debug panel sample telemetry presets.
- README **Hardware & MQTT reference** (ESP32 pin map, every topic) and `PINS` in config.

### Changed
- The 3D view fills the window height; side panels are narrower, denser and scroll on their own.
- The living-room PIR moved from the far corner to the wall beside the front door.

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
