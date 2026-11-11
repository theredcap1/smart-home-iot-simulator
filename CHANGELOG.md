# Changelog

All notable changes to this project. Versions are tagged in git (`git tag`),
so `git checkout v0.2.0` brings back any earlier version.

## [Unreleased]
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
