(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const escapeHtml = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[char]));

  const stream = $("stream");
  const videoError = $("video-error");
  let retryTimer = null;

  function scheduleStreamRetry() {
    videoError.classList.remove("hidden");
    if (retryTimer) {
      clearTimeout(retryTimer);
    }
    retryTimer = setTimeout(() => {
      stream.src = "/stream.mjpg?t=" + Date.now();
    }, 2500);
  }

  stream.addEventListener("load", () => videoError.classList.add("hidden"));
  stream.addEventListener("error", scheduleStreamRetry);

  function setConnection(ok, detail) {
    const pill = $("connection");
    pill.textContent = ok ? "live" : "service offline";
    pill.className = "pill " + (ok ? "online" : "offline");
    pill.title = detail || "";
  }

  function formatUptime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours) return `${hours}h ${minutes}m ${secs}s`;
    if (minutes) return `${minutes}m ${secs}s`;
    return `${secs}s`;
  }

  function faceBadge(face) {
    if (face.usable === false) return '<span class="badge unknown">' + escapeHtml(face.reason || "not usable") + "</span>";
    if (face.known && face.allowed) return '<span class="badge allow">allow</span>';
    if (face.known) return '<span class="badge deny">deny</span>';
    return '<span class="badge unknown">unknown</span>';
  }

  function renderFaces(faces) {
    const list = $("live-faces");
    if (!faces || faces.length === 0) {
      list.innerHTML = '<li class="muted">No face</li>';
      return;
    }
    list.innerHTML = faces.map((face) => {
      const name = face.known ? face.name : "Unknown";
      return (
        "<li>" +
          '<span class="name">' + escapeHtml(name) + "</span>" +
          faceBadge(face) +
          '<span class="sim">' + Number(face.similarity).toFixed(2) + "</span>" +
        "</li>"
      );
    }).join("");
  }

  function presenceText(presence) {
    if (!presence) return "—";
    switch (presence.state) {
      case "allowed": return presence.name + " (" + Math.round(presence.similarity * 100) + " %)";
      case "denied": return presence.name + " — not allowed";
      case "unknown": return "unknown person";
      case "looking": return "face not usable";
      default: return "nobody";
    }
  }

  function renderGallery(gallery) {
    const list = $("gallery");
    if (!gallery || !gallery.names || gallery.names.length === 0) {
      list.innerHTML = '<li class="muted">No faces enrolled</li>';
      return;
    }
    list.innerHTML = gallery.names.map((person) =>
      "<li>" +
        '<span class="name">' + escapeHtml(person.name) + "</span>" +
        '<span class="badge ' + (person.allow ? "allow" : "deny") + '">' +
          (person.allow ? "allow" : "deny") +
        "</span>" +
        '<span class="sim">' + person.samples + " samples</span>" +
      "</li>"
    ).join("");
  }

  function eventDetail(event) {
    switch (event.kind) {
      case "garage_open":
        return `Garage opened for ${event.name} (${Number(event.similarity).toFixed(2)})`;
      case "presence":
        return event.state === "allowed" ? `${event.name} is in front of the camera`
          : event.state === "none" ? "Nobody in front of the camera"
          : event.state === "looking" ? "Face in view but not usable (turned away / blurred)"
          : event.state === "denied" ? `${event.name} is in front (not allowed)`
          : "Unknown person in front";
      case "garage_close":
        return `Garage closed (${event.name || "nobody"} gone)`;
      case "garage_unacked":
        return `Command ${event.command} sent, but the ESP32 did not answer (${event.esp32})`;
      case "garage_armed":
        return "Garage armed";
      case "garage_disarmed":
        return "Garage disarmed";
      case "garage_would_open":
        return `Would open for ${event.name} (garage disabled)`;
      case "garage_error":
        return `Garage open failed for ${event.name}: ${event.error}`;
      case "face":
        return event.label || "Face recognized";
      case "camera":
        return event.connected ? "Camera connected" : `Camera lost: ${event.error || ""}`;
      default:
        return event.label || event.kind || "event";
    }
  }

  function renderEvents(events) {
    const list = $("events");
    if (!events || events.length === 0) {
      list.innerHTML = '<li class="muted">No events yet</li>';
      return;
    }
    list.innerHTML = events.map((event) =>
      "<li>" +
        '<span class="time">' + escapeHtml(event.time || "") + "</span>" +
        '<span class="kind">' + escapeHtml(event.kind || "") + "</span>" +
        '<span class="detail">' + escapeHtml(eventDetail(event)) + "</span>" +
      "</li>"
    ).join("");
  }

  function render(status) {
    const camera = status.camera || {};
    const recognition = status.recognition || {};
    const garage = status.garage || {};
    const faces = recognition.faces || [];

    $("stat-camera").textContent = camera.connected
      ? `${camera.width}×${camera.height} @ ${camera.fps} fps`
      : "offline";
    $("stat-presence").textContent = presenceText(status.presence);
    $("stat-faces").textContent = String(faces.length);
    $("stat-inference").textContent = `${recognition.inference_ms || 0} ms @ ${recognition.fps || 0} fps`;

    let garageText;
    if (!garage.enabled) {
      garageText = "disabled";
    } else if (garage.connected) {
      garageText = garage.last_open ? `open ${garage.last_open}` : "armed";
      if (garage.esp32 === "offline") garageText += " · ESP32 offline";
      else if (garage.esp32 === "checking") garageText += " · checking ESP32";
    } else {
      garageText = "mqtt offline";
    }
    $("stat-garage").textContent = garageText;

    $("camera-meta").textContent = camera.connected
      ? `${camera.url} · ${camera.width}×${camera.height} @ ${camera.fps} fps`
      : `${camera.url} · ${camera.error || "connecting…"}`;
    $("model-meta").textContent = status.model
      ? `${status.model.name} · threshold ${status.model.threshold} · ${status.model.det_size}px`
      : "model —";

    renderFaces(faces);
    renderGallery(status.gallery);
    renderEvents(status.events);
    $("uptime").textContent = `up ${formatUptime(status.uptime_s)}`;

    if (camera.connected) {
      videoError.classList.add("hidden");
    }
  }

  async function refresh() {
    try {
      const response = await fetch("/status.json", { cache: "no-store" });
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      const status = await response.json();
      render(status);
      setConnection(true);
    } catch (error) {
      setConnection(false, error.message);
    }
  }

  refresh();
  setInterval(refresh, 1000);
})();
