# Smart Home IoT Simulator (3D)

Interactive 3D simulation of the M2 SDSI Cloud & IoT mini-project: a house with
a garden, a living room and a garage, with security & surveillance,
environmental monitoring, the smart garden, the garage shutter on PIR, the MQTT
traffic, the AWS pipeline and Grafana-style dashboards.

A **Winter / Summer** switch changes the outdoor climate: the unheated room
gets cold in winter (≈ 12 °C) and hot and humid in summer (≈ 30 °C, 75 %),
which triggers the comfort alerts. The garden dries slowly in winter and fast
in summer, and the 3D scene shows snow or summer sun. Climate values are in
`SEASONS` / `CLIMATE` in `js/config.js`.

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

**GitHub Pages (automatic, already configured)**
1. Create an empty repository on GitHub and push this one:
   ```bash
   git remote add origin https://github.com/<you>/smart-home-iot-simulator.git
   git push -u origin main --tags
   ```
2. On GitHub: **Settings → Pages → Source: GitHub Actions**
   (on a free plan the repository must be public for Pages to work).
3. **Actions → Deploy to GitHub Pages → Run workflow** publishes the site at
   `https://<you>.github.io/smart-home-iot-simulator/`. To deploy on every push
   instead, add a `push` trigger in `.github/workflows/deploy-pages.yml`.

**Netlify / Vercel / Cloudflare Pages**: import the repository, leave the build
command empty and set the publish directory to the repository root.

All paths in the app are relative, so it works under a sub-path too.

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
 UI buttons / 3D clicks
          │
          ▼
     actions.js ───────────► devices/*  (ESP32 nodes, "Wokwi")
                                 │  publish(topic, payload)
                                 ▼
                          cloud/iotCore.js  (AWS IoT Core = MQTT broker)
                                 │  topic filter match
                                 ▼
                          cloud/iotRules.js  ──► Timestream / S3 / DynamoDB  (cloud/storage.js)
                                 │                        │
                                 ▼                        ▼
                          cloud/lambdas/*           ui/charts.js  (Grafana reads Timestream)
                           │         │
                    SNS toast   MQTT command (…/cmd) ──► devices/* actuators
```

Every simulated second (`js/main.js`):
`tickPeople()` → `tickDevices()` (sensors read the world, publish) → `runSchedules()` (EventBridge Lambdas) → UI renders.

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
  config.js             timings, thresholds, seasons / climate, ALL MQTT topics
  actions.js            every user action (buttons and 3D clicks call these)
  core/
    state.js            single state object (= device shadow)
    bus.js              in-app event bus (tick, mqtt:message, sns, flow…)
    clock.js            simulation clock: tick (1 s), physics (30 ms), step()
    logger.js           namespaced console logging (?debug=…)
    format.js           small formatting helpers
  world/
    people.js           resident & visitor positions/paths (read by the PIRs)
  devices/              one file per ESP32 node
    securityNode.js     G1: room PIR, garage PIR, door & window contacts, intrusion
    lightNode.js        living-room light (manual switch)
    environmentNode.js  G3: DHT22 with a room model that follows the season
    gardenNode.js       G4: soil moisture probe + solenoid valve (season-dependent drying)
    garageNode.js       roller shutter motor
  cloud/                simulated AWS
    iotCore.js          MQTT broker (publish / subscribe with + and #)
    iotRules.js         IoT rules: topic → storage / Lambda   ← start here when a message "does nothing"
    scheduler.js        EventBridge schedules
    storage.js          Timestream, S3, DynamoDB, SNS
    lambdas/
      runtime.js        defineLambda(): memory, CloudWatch logs, commands
      securityLambda.js G1 intrusion → SNS + DynamoDB
      environmentLambda.js G3 too hot / too cold / too humid alerts
      gardenLambda.js   G4 open below threshold, close when wet enough
      garageLambda.js   garage PIR → open shutter, auto-close
  scene/                Three.js (only READS the state)
    index.js            builds the parts, render loop, scene API
    setup.js            renderer, camera, controls, lights
    builders.js         mesh helpers + clickable registry
    layout.js           shared 3D positions
    house.js garage.js garden.js people.js
    effects.js          season & day/night sky, water, rain/snow, Wi-Fi rings, alarm beacon
    labels.js           floating sensor read-outs
    interaction.js      hover / click picking
    cameras.js          camera presets
  ui/
    index.js            UI entry point
    panels.js           side panels (render only)
    controls.js         button → action wiring
    charts.js           Grafana-like charts from Timestream
    consoles.js         MQTT + CloudWatch log tabs with filter
    notifications.js    toasts, security event log, data-path flashes
    debugPanel.js       🐞 debug drawer
    dom.js              DOM helpers
legacy/                 the earlier single-file versions (2D and 3D)
```

## Debugging

| Tool | How |
|---|---|
| **🐞 Debug panel** | Header button or the <kbd>`</kbd> key. Live state, Lambda memory, MQTT subscriptions, IoT rules, storage sizes. |
| **Step mode** | In the debug panel, **⏭ Step 1 s** pauses and advances exactly one simulated second. |
| **Inject a message** | Debug panel → *Publish an MQTT message*, e.g. topic `home/garden/valve/cmd`, payload `{"valve":"open"}`. |
| **MQTT / CloudWatch tabs** | Under the charts. Filter box matches topics, Lambda names, payload text. CloudWatch shows each Lambda decision. |
| **Console logs** | Add `?debug=mqtt,lambda` to the URL, or `app.setDebug('*')` in the F12 console. Namespaces: `mqtt`, `rule`, `lambda:<Name>`, `device:<node>`, `scene:click`, `bus`. |
| **Console handle** | Type `app` in the F12 console: `app.state`, `app.actions.toggleDoor()`, `app.iot.publish(...)`, `app.lambdas.GardenIrrigation.memory`, `app.storage.timestream.series('moisture')`, `app.step()`. |
| **Isolated errors** | A crash in one bus handler, MQTT subscriber or Lambda is logged with its name and does not stop the others. A missing HTML id throws `#id not found in index.html`. |

### Where to look

- Button does nothing → `ui/controls.js` (wiring) then `actions.js`.
- Device does not react to a command → `devices/<node>.js` `init()` subscription, check the topic in `config.js`.
- Message published but no effect → `cloud/iotRules.js`, then the CloudWatch tab.
- Chart empty → the `Store…` rules in `iotRules.js` (charts only read Timestream).
- Something looks wrong in 3D but the panels are right → `scene/<part>.js` `update()`.
- Tuning (thresholds, periods, season climate) → `config.js`.
