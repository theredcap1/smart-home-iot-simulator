"""Small in-memory + JSON-lines event log for the web page and terminal."""

from __future__ import annotations

import json
import threading
import time
from collections import deque
from datetime import datetime
from pathlib import Path


class EventLog:
    def __init__(self, path: str | Path, keep: int = 200):
        self.path = Path(path)
        self.keep = max(20, int(keep))
        self._events: deque[dict] = deque(maxlen=self.keep)
        self._lock = threading.Lock()
        self._load()

    def _load(self) -> None:
        if not self.path.is_file():
            return
        try:
            lines = self.path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            return
        for line in lines[-self.keep :]:
            try:
                event = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(event, dict):
                self._events.append(event)

    def add(self, kind: str, **data) -> dict:
        now = time.time()
        event = {
            "kind": kind,
            "ts": now,
            "time": datetime.fromtimestamp(now).strftime("%H:%M:%S"),
            **data,
        }
        with self._lock:
            self._events.append(event)
            try:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with self.path.open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(event, ensure_ascii=False) + "\n")
            except OSError:
                pass
        return event

    def recent(self, count: int = 15) -> list[dict]:
        with self._lock:
            return list(self._events)[-max(1, count) :][::-1]
