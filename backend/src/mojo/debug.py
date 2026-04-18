from __future__ import annotations

import json
import sys
import time
from collections import deque
from typing import Any

from mojo.config import Config, LoggingConfig

# ---------------------------------------------------------------------------
# Level ordering
# ---------------------------------------------------------------------------

_LEVELS: dict[str, int] = {
    "debug": 10,
    "info": 20,
    "warn": 30,
    "error": 40,
}


def _level_int(level: str) -> int:
    return _LEVELS.get(level.lower(), 20)


# ---------------------------------------------------------------------------
# Ring buffer
# ---------------------------------------------------------------------------


class RingBuffer:
    """Fixed-capacity deque of structured log events."""

    def __init__(self, capacity: int) -> None:
        self._buf: deque[dict[str, Any]] = deque(maxlen=capacity)

    def push(self, event: dict[str, Any]) -> None:
        self._buf.append(event)

    def snapshot(self) -> list[dict[str, Any]]:
        return list(self._buf)


# ---------------------------------------------------------------------------
# Logger
# ---------------------------------------------------------------------------


class Logger:
    """
    Central structured logger for the Mojo backend.

    One instance per process — do not construct additional loggers.
    Configured from LoggingConfig; call Logger.reconfigure() if you need to
    update after construction (test use only).
    """

    def __init__(self, config: LoggingConfig) -> None:
        self._global_level = _level_int(config.level)
        self._sink = config.sink
        # Per-module level overrides from [logging.modules]
        raw_overrides: dict[str, Any] = config.modules.model_extra or {}
        self._module_levels: dict[str, int] = {
            k: _level_int(str(v)) for k, v in raw_overrides.items()
        }
        self._ring = RingBuffer(config.ring_size)
        self._start_time = time.monotonic()

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def debug(self, module: str, event: str, ctx: dict[str, Any] | None = None) -> None:
        self._emit("debug", module, event, ctx)

    def info(self, module: str, event: str, ctx: dict[str, Any] | None = None) -> None:
        self._emit("info", module, event, ctx)

    def warn(self, module: str, event: str, ctx: dict[str, Any] | None = None) -> None:
        self._emit("warn", module, event, ctx)

    def error(
        self,
        module: str,
        event: str,
        err: BaseException | None = None,
        ctx: dict[str, Any] | None = None,
    ) -> None:
        extra: dict[str, Any] = {}
        if err is not None:
            extra["error"] = str(err)
            extra["error_type"] = type(err).__name__
        merged = {**(ctx or {}), **extra}
        self._emit("error", module, event, merged if merged else None)

    def get_ring_snapshot(self) -> list[dict[str, Any]]:
        """Return a copy of ring buffer contents for the /debug endpoint."""
        return self._ring.snapshot()

    def uptime_s(self) -> float:
        return time.monotonic() - self._start_time

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------

    def _effective_level(self, module: str) -> int:
        return self._module_levels.get(module, self._global_level)

    def _emit(
        self,
        level: str,
        module: str,
        event: str,
        ctx: dict[str, Any] | None,
    ) -> None:
        if _level_int(level) < self._effective_level(module):
            return

        record: dict[str, Any] = {
            "ts": time.time(),
            "level": level,
            "module": module,
            "event": event,
        }
        if ctx:
            record["ctx"] = ctx

        if "ring" in self._sink:
            self._ring.push(record)

        if "stdout" in self._sink:
            # Write as compact JSON line — parseable by any log viewer.
            sys.stdout.write(json.dumps(record, separators=(",", ":")) + "\n")
            sys.stdout.flush()


# ---------------------------------------------------------------------------
# Module-level singleton
#
# Initialised with defaults. main.py replaces it once config is loaded.
# ---------------------------------------------------------------------------

log: Logger = Logger(LoggingConfig())


def init(config: Config) -> None:
    """
    Replace the module-level logger with a fully configured instance.

    Called once at process startup (main.py → init(cfg)). Subsequent calls
    are no-ops so tests can call init() freely without side effects.
    """
    global log  # noqa: PLW0603 — intentional singleton replacement
    log = Logger(config.app.logging)
