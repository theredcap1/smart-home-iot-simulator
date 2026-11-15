# FaceCam — live IP camera + face recognition for the garage

A self-contained prototype that turns a phone (or any MJPEG camera) into a
**local face-recognition door camera**. Recognized people can be allowed or
denied the garage; an allowed face publishes one MQTT command that the existing
ESP32 sketch already understands.

Everything in this folder is independent of the 3D simulator. **Nothing in
`simulation/` is used or modified.**

```
 phone "IP camera" app  ──MJPEG over Wi-Fi──►  this PC
 (or RTSP / snapshot URL)                     │
                                              │  InsightFace (buffalo_s, ONNX, CPU)
                                              │  detect → embed → compare to gallery
                                              ▼
                                    ┌───────────────────┐
                                    │  terminal output  │
                                    │  http://localhost:8090  (annotated live page)
                                    └─────────┬─────────┘
                                              │ only if the face is enrolled AND allowed
                                              ▼
                         HiveMQ  houssem/smarthome/garage/set = ON
                                              ▼
                         ESP32 (already subscribed) → garage opens
```

Face recognition runs on the PC. Frames are never uploaded anywhere. The
garage command is **disabled by default**: you can watch, enroll and test the
recognition first, then arm it deliberately.

---

## 1. Requirements

- Windows 10/11 (the helper scripts are `.bat`; the Python code also runs on
  Linux/macOS).
- Python **3.10 or newer** on `PATH`.
- The phone and the PC on the **same Wi-Fi/LAN**.
- ~500 MB of disk for the virtual environment and the face models.
- A CPU is enough: about **50–80 ms per frame** with `buffalo_s` at
  `det_size=640`.

---

## 2. Quick start

```
setup.bat
```

This creates `.venv/`, installs the dependencies and runs the setup checks.
The first real run downloads the face model (`buffalo_s`, ~125 MB) into
`.models/`; it is cached afterwards.

Then:

```
probe.bat --host <PHONE_IP>      # find the working MJPEG URL
enroll.bat --name YourName --allow
run.bat                          # terminal + http://localhost:8090
```

---

## 3. Set up the phone camera

1. Install the phone app named **IP camera** (the Android/iOS app that serves an
   MJPEG stream over HTTP).
2. Connect the phone to the same Wi-Fi as the PC.
3. Start the server in the app. Note the address it shows, for example
   `http://192.168.1.50:8080`.
4. Open that address in the phone's own browser first; if the app shows a video
   page, the server is running.

Common stream paths (the app and its port vary):

| URL | Typical source |
|---|---|
| `http://PHONE_IP:8080/video` | most "IP camera"/"IP Webcam" apps (MJPEG) |
| `http://PHONE_IP:8080/mjpeg` | some builds |
| `http://PHONE_IP:8080/shot.jpg` | single JPEG snapshot |
| `rtsp://PHONE_IP:8554/live` | RTSP apps (opened through OpenCV) |

### Find the exact URL

```
probe.bat --host 192.168.1.50
```

It tries the common ports/paths, prints the working URL and saves one frame to
`data/probe.jpg` so you can confirm the image is really the camera.

Test one URL directly:

```
probe.bat --url http://192.168.1.50:8080/video
```

### Put the URL in the config

Edit `config.json`:

```json
"camera": {
  "url": "http://192.168.1.50:8080/video",
  "mode": "auto"
}
```

`mode` may be `auto` (recommended), `mjpeg`, `opencv` (RTSP/RTMP) or `snapshot`
(single-JPEG polling). With `auto`, an `http(s)` URL is treated as MJPEG unless
it looks like a snapshot path, and anything else goes through OpenCV.

If the app asks for a login, either embed it in the URL
(`http://user:pass@192.168.1.50:8080/video`) or fill `camera.username` /
`camera.password`.

> The phone must keep the app in the foreground / keep the server running, and
> the phone must not go to sleep. A charger and "keep screen on" help.

---

## 4. Enroll faces (who may open the garage)

Enrollment is local and takes a few seconds per person. Two ways:

### From the live camera (recommended)

```
enroll.bat --name Name --allow
```

Follow the prompts on the preview window and in the terminal: it captures
**10 samples** (look straight, turn a little left/right, chin up/down, a bit closer
and farther). Only sharp, front-facing frames count, and a sample too similar to the
previous one is skipped, so move your head a little. Do it **where the camera
actually sits** (same distance, same light). Use `--samples 14` for more, or
`--append` to add samples to an existing person without replacing them.
`faces.bat` shows the sample count and how consistent they are (`SELF-SIM`);
with fewer than 8 samples FaceCam warns at startup.

### From photos

```
enroll.bat --name Name --allow --images me1.jpg me2.jpg me3.jpg
```

Use 3–5 photos: front-facing, even lighting, no sunglasses, slightly different
angles. The largest face in each photo is used.

### Allow vs deny

| Flag | Meaning |
|---|---|
| `--allow` | recognized **and** may open the garage (default) |
| `--deny` | recognized by name, but **never** opens the garage |

Unknown faces never open the garage, regardless of settings.

Change it later without re-enrolling:

```
faces.bat allow Name
faces.bat deny  Name
```

### Manage the gallery

```
faces.bat                 # list everyone, their garage permission and samples
faces.bat remove Name
```

The gallery is stored in `data/gallery.json` (git-ignored). It holds embeddings
(numeric vectors), not photos, but it is still biometric data — keep it local.

---

## 5. Run it

```
run.bat
```

- **Terminal view**: who is in front of the camera and when that changes
  (`presence: ALLOWED Name (similarity 0.63)`, `presence: nobody in view`), plus
  camera/garage/MQTT messages and a 15 s summary. `run.bat --verbose` also prints
  every recognised face.
- **Live page**: <http://localhost:8090> — annotated MJPEG stream, live faces,
  enrolled gallery, garage state and recent events.
- The same stream is available at `http://localhost:8090/stream.mjpg`, so the
  simulator's CCTV check can point at it later without changing `simulation/`.

Useful options (also accepted by `run.bat`):

```
run.bat --url http://192.168.1.50:8080/video
run.bat --port 8090 --threshold 0.45
run.bat --garage          # arm the garage trigger for this run
run.bat --window          # also open a local OpenCV window
run.bat --no-auto-close   # never close the garage automatically
run.bat --verbose         # print every recognised face
```

Environment overrides: `FACECAM_CAMERA_URL`, `FACECAM_GARAGE_ENABLED`,
`FACECAM_MQTT_BROKER`, `FACECAM_WEB_PORT`, `FACECAM_MODEL`,
`FACECAM_THRESHOLD`.

---

## 6. Arm the garage (last, deliberate step)

The recognition pipeline is fully testable while the garage stays **off**. In
that mode the terminal logs what it *would* do:

```
garage: DISABLED - would open for Name (0.71); set garage.enabled=true to arm it
```

When you are satisfied with recognition:

1. **Check the broker path.** The sketch subscribes to
   `houssem/smarthome/garage/set` and opens the garage on payload `ON`
   (and closes on `OFF`). These are already the defaults in `config.json`.
2. **Test the command** without any face logic:

   ```
   test_garage.bat on
   test_garage.bat off
   ```

   This asks for confirmation, connects to HiveMQ, publishes once and exits.
3. **Arm the service**, either:

   ```json
   "garage": { "enabled": true, ... }
   ```

   in `config.json`, or run `run.bat --garage`.

Once armed, an allowed person must be **present** (see "Presence" below), then one
`ON` is published. Further opens are blocked for `garage.cooldown_s` (30 s). If
MQTT is offline the attempt is retried after `garage.retry_s` (5 s).

### Presence: why one frame never decides

One frame is noisy: the same person scores 0.46-0.74, and a head turned to the
screen scores 0.05-0.15 ("Unknown"). So the recognizer first rates every face
(front-facing? sharp? big enough? `recognition.max_yaw / min_sharpness /
min_face_px`); a face that fails is drawn grey ("turned away", "blurry",
"too far") and is **neither a match nor a mismatch**. The presence tracker
(`presence.py`, `presence.*` in `config.json`) then looks at the last
`window_s` (2.5 s) of usable frames:

- `allowed`: at least `confirm_hits` (3) usable matches of an allowed person,
  at least half of the usable frames, mean similarity >= `open_similarity` (0.50).
- Held until `leave_grace_s` (2 s) pass without a new match, so looking at the
  screen for a moment does not cancel it.
- `denied` / `unknown` never open anything. `looking` = a face in view that is not
  usable yet. `none` = nobody (also when the camera drops).

`/status.json` has this as `presence`; the dashboard and the simulator read it.

The service also publishes a small JSON event to
`houssem/smarthome/face/event` on each open (no image data).

### Arm / disarm from the dashboard

When the dashboard shows FaceCam's stream (`http://127.0.0.1:8090/stream.mjpg`,
on `start.bat` or on the hosted site) a **Real garage (ESP32)** row appears
with an **Arm / Disarm** button and the door state. FaceCam always starts
*disarmed* unless `garage.enabled` is true; arming is a deliberate click and the
MQTT connection is only opened the first time you arm. Only pages listed in
`web.allowed_origins` (the web.app site and `localhost:8080` by default) can use
the button; other websites are refused with 403.

### Auto-close

On by default (`garage.auto_close`; `run.bat --no-auto-close` turns it off).
FaceCam publishes `OFF` once the allowed person has been out of the picture for
`garage.close_after_s` (10 s). It only closes a door **it** opened, also when the
camera drops, and also if you disarmed in the meantime. If the ESP32 already
reports the door closed, nothing is sent.

The ESP32 reports its real state (retained `ON`/`OFF`) on
`houssem/smarthome/garage` and a live telemetry message every 60 s. FaceCam
listens to both: **retained messages prove nothing** (they stay on the broker
after the board is switched off), only a live message does. So the dashboard says
`ESP32 offline` instead of showing an old "door closed", and after each command
FaceCam checks that the board echoed its new state: otherwise it logs
`command 'ON' sent, but the ESP32 did not answer` (event `garage_unacked`).

### Test without the ESP32

`mock_esp32.bat` behaves like the sketch: it listens on `<prefix>/garage/set`
(`ON`/`1`/`TRUE`/`OPEN` opens, anything else closes), prints
`GARAGE OPEN (gate LED ON)` / `CLOSED`, and publishes the retained state.

The default topic is on the public HiveMQ broker, so use a private prefix for
tests (use the same one on both sides):

```
mock_esp32.bat --suggest-prefix                    # prints e.g. facecam-test/ab12cd34
mock_esp32.bat --prefix facecam-test/ab12cd34
run.bat --garage --auto-close --prefix facecam-test/ab12cd34
```

Show an enrolled, allowed face: the mock prints OPEN once you are recognised; leave
the picture: it prints CLOSED after `close_after_s`. Unknown or denied faces do
nothing. `test_presence.bat` runs the offline checks of the presence tracker, the
quality gate and the garage gate (no camera/MQTT), including a replay of a real
log.
To see the 3D house follow it, turn the simulator's HiveMQ link on with the same
prefix.

---

## 7. Tuning

All in `config.json`:

| Setting | Default | What it does |
|---|---|---|
| `recognition.threshold` | `0.45` | Cosine similarity needed to accept a face. Higher = stricter. |
| `recognition.det_size` | `640` | Detector input. `320` is faster, `640` is more reliable at distance. |
| `recognition.process_every` | `2` | Run recognition every Nth frame; keeps the stream smooth. |
| `recognition.min_face_px` | `80` | Faces smaller than this are "too far" (unusable). |
| `recognition.det_thresh` | `0.6` | Detector confidence before a face is considered. |
| `recognition.max_yaw` | `0.45` | Head turn tolerated (0 = frontal, ~0.5 = 45 degrees); beyond it the face is "turned away". |
| `recognition.min_sharpness` | `25` | Blur limit (Laplacian variance of the crop); below it the face is "blurry". |
| `recognition.min_quality` | `0.45` | Combined 0..1 score under which a face is unusable. |
| `presence.window_s` | `2.5` | Seconds of recent frames the decision looks at. |
| `presence.confirm_hits` | `3` | Usable matches needed in the window. |
| `presence.min_ratio` | `0.5` | Share of the usable frames that must match. |
| `presence.open_similarity` | `0.50` | Mean similarity needed to count as present. |
| `presence.leave_grace_s` | `2.0` | How long a present person stays present without a new match. |
| `recognition.model` | `buffalo_s` | `buffalo_l` is more accurate but slower and larger. |
| `garage.confirm_frames` | `3` | Deprecated (use `presence.confirm_hits`). |
| `garage.cooldown_s` | `30` | Minimum time between garage commands. |
| `garage.auto_close` | `true` | Publish `OFF` after the allowed person has left the picture. |
| `garage.close_after_s` | `10` | Seconds without an allowed face before closing. |
| `web.allowed_origins` | web.app + localhost:8080 | Pages allowed to arm/disarm and read `/status.json` from a browser. |
| `web.port` | `8090` | Live page port. |
| `web.host` | `0.0.0.0` | `0.0.0.0` lets other devices on the LAN open the page. |

Reference numbers from a real session (phone camera, `buffalo_s`): the enrolled
person scores **0.46-0.74** (median about 0.6) when facing the camera, a different
face stays below ~0.45, and a head turned away scores 0.05-0.15. Do not lower
`threshold` to cure flicker: the quality gate and the presence tracker do that.
If you are still rejected, **re-enroll** (10 samples, where the camera sits) and
run `calibrate.bat` (you, 20 s) then `calibrate.bat --impostor` (someone else):
it prints the score percentiles and suggests `threshold` / `open_similarity`. If
the two overlap, try `recognition.model: buffalo_l` (re-enroll afterwards).

### Which face can open the garage

- Enrolled + `allow` → may open.
- Enrolled + `deny` → shown by name, logged, **never** opens.
- Unknown → shown as unknown, **never** opens.

---

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| `camera: connecting…` forever | Phone and PC on different networks, app server stopped, wrong IP, or Windows Firewall blocking Python. Allow Python on **private** networks. |
| `probe` finds nothing | Check the port/path in the app itself; try `--url` with the exact URL the app advertises. Some apps use HTTPS or a login. |
| `UnidentifiedImageError` / "did not return a JPEG" | The URL is an HTML page, not the stream. Use `/video`, `/mjpeg` or `/shot.jpg`. |
| Web page opens but no video | Camera not connected yet — the page says so. Check the terminal for the camera error. |
| `Cannot start the web page ... port in use` | Change `web.port` or stop the other program. `doctor.bat` checks the port. |
| Slow / laggy video | Lower `camera.max_width` to `640`, use `det_size: 320`, or increase `process_every` to `3`. |
| Face not recognized / slow to open | Read the grey labels on the picture: "turned away" = face the camera, "blurry" = hold still / more light, "too far" = come closer (> 80 px). Then re-enroll with 10 samples where the camera sits and run `calibrate.bat`. |
| Dashboard says `ESP32 offline` | Armed, but no live message from the board (telemetry comes every 60 s). Power it on, check its Wi-Fi, or test with `mock_esp32.bat`. Commands are still sent but nothing moves. |
| Someone else is recognized as you | Raise `threshold`, re-enroll with fewer blurry samples, and check the reported similarity in the terminal. |
| Model download fails | The first run needs internet. Re-run `doctor.bat --download-model`. |
| MQTT never connects | HiveMQ may be unreachable from your network; try `doctor.bat --mqtt`. Port 1883 must be allowed outbound. |
| Garage does nothing | It is disabled by default. Confirm `garage.enabled` is `true` (or `--garage`), and that the ESP32 is online and subscribed. Test with `test_garage.bat on`. |

Run all checks at once:

```
doctor.bat --camera --mqtt --download-model
```

---

## 9. Security notes — read before arming

This is a prototype, and it is deliberately honest about its limits:

- **No liveness / anti-spoofing.** A printed photo or a phone screen held to the
  camera can be recognized. Do not rely on this as the only lock on a real
  garage. Add a second factor (PIN, phone proximity, a button press within N
  seconds) or a liveness-capable camera before daily use.
- **Public HiveMQ.** `broker.hivemq.com` is a free public broker. Anyone who
  knows the topic can publish `ON` and open the garage. For anything real, use a
  private broker (or at least a secret prefix) and credentials/TLS
  (`garage.tls`, `garage.username`, `garage.password`).
- **The web page has no authentication.** It exposes the camera stream to anyone
  who can reach port 8090. Keep `web.host` at `127.0.0.1` if that matters, or
  run it only on a trusted LAN.
- **Biometrics stay local.** `data/gallery.json` and `data/events.jsonl` are
  git-ignored; do not copy them around. Deleting the gallery removes the
  enrolled identities.
- **The sketch has hardcoded Wi-Fi and Blynk credentials.** Do not publish or
  commit them; rotate them if this repo becomes public.
- Face recognition is probabilistic: tune the threshold, watch the similarity
  values in the terminal, and prefer `deny` for anyone who should not open the
  garage even if recognized.

---

## 10. Files

```
IP camera/
├─ config.json            active configuration (edit camera.url here)
├─ requirements.txt
├─ setup.bat              create .venv + install + doctor
├─ run.bat                start the service
├─ enroll.bat             enroll a face (allow/deny)
├─ faces.bat              list / remove / allow / deny
├─ probe.bat              find and test the camera URL
├─ doctor.bat             environment + camera + MQTT checks
├─ test_garage.bat        publish ON/OFF once (with confirmation)
├─ mock_esp32.bat         fake ESP32 garage for testing without the board
├─ test_presence.bat      offline checks: presence, quality gate, garage gate
├─ test_gate.bat          offline checks of the garage gate / auto-close
├─ calibrate.bat          measure recognition scores, suggest thresholds
├─ facecam/
│  ├─ camera.py           MJPEG, OpenCV and snapshot readers + probe
│  ├─ config.py           dataclasses + config.json loader
│  ├─ recognizer.py       InsightFace detect/embed/match + face quality gate
│  ├─ presence.py         who is in front of the camera (smoothed over time)
│  ├─ gallery.py          enrollments, allow/deny, similarity matching
│  ├─ service.py          main loop, garage gate (open / auto-close)
│  ├─ garage.py           HiveMQ publish
│  ├─ web.py              MJPEG stream + /status.json
│  ├─ overlay.py          boxes, labels, HUD
│  ├─ events.py           in-memory + JSON-lines event log
│  ├─ enroll.py           enrollment CLI (guided, quality-gated)
│  ├─ faces.py            gallery CLI
│  ├─ calibrate.py        score percentiles + threshold suggestion
│  ├─ mock_esp32.py       fake ESP32 for tests
│  ├─ test_presence.py    offline tests (presence, quality, log replay)
│  ├─ test_gate.py        offline tests (garage gate)
│  ├─ probe.py            URL scanner CLI
│  ├─ doctor.py           setup checks CLI
│  └─ test_garage.py      one-shot garage command CLI
├─ web/                   live page (index.html, style.css, app.js, favicon.svg)
├─ data/                  gallery.json, events.jsonl, probe.jpg (git-ignored)
├─ .models/               downloaded ONNX models (git-ignored)
└─ .venv/                 Python virtual environment (git-ignored)
```

## 11. How it works

1. A background thread reads the camera continuously and keeps only the newest
   frame, so recognition can never build a lagging video queue.
2. Every `process_every` frames, InsightFace detects faces and computes a
   512-D normalized embedding for each; each face is rated (pose, sharpness,
   size) and unusable ones are set aside.
3. Each embedding is compared (cosine similarity) against every enrolled
   sample; the best match above `threshold` names the face.
4. The gallery's `allow` flag decides whether that name may open the garage.
5. The presence tracker smooths the usable matches over ~2.5 s into one stable
   state (allowed / denied / unknown / looking / none). Only `allowed` makes the
   garage gate publish `ON` (once per cooldown), and it publishes `OFF` after
   the person has been gone for `close_after_s`.
6. The annotated frame is JPEG-encoded and pushed to the local web page and to
   `/stream.mjpg`.

The MQTT command is exactly what the existing ESP32 sketch already handles:

```
topic:   houssem/smarthome/garage/set
payload: ON   (open)   /   OFF (close)
```
