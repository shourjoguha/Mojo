from __future__ import annotations

import time
from contextlib import asynccontextmanager
from typing import AsyncIterator

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from mojo import __version__
from mojo.config import Config, load_config
from mojo.ws.server import audio_ws_handler

import mojo.debug as _debug_mod

# ---------------------------------------------------------------------------
# App factory
# ---------------------------------------------------------------------------

_START_TIME = time.monotonic()


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    cfg: Config = load_config()
    _debug_mod.init(cfg)
    _debug_mod.log.info("backend", "startup", {"version": __version__, "port": cfg.app.server.backend_port})
    yield
    _debug_mod.log.info("backend", "shutdown")


def create_app() -> FastAPI:
    cfg: Config = load_config()

    app = FastAPI(
        title="Mojo Backend",
        version=__version__,
        lifespan=_lifespan,
    )

    # ------------------------------------------------------------------
    # Health
    # ------------------------------------------------------------------

    @app.get("/health")
    async def health() -> dict[str, object]:
        return {
            "status": "ok",
            "version": __version__,
            "uptime_s": round(time.monotonic() - _START_TIME, 2),
        }

    # ------------------------------------------------------------------
    # Debug snapshot
    # ------------------------------------------------------------------

    @app.get("/debug")
    async def debug() -> dict[str, object]:
        # Overlay mode guard: if "off", return 404.
        if cfg.app.debug.overlay_mode == "off":
            from fastapi import HTTPException
            raise HTTPException(status_code=404, detail="debug endpoint disabled")

        return {
            "version": __version__,
            "uptime_s": round(_debug_mod.log.uptime_s(), 2),
            "models": {},  # TODO(M3): populated by ModelRegistry
            "ws_connections": 0,  # TODO(M1): track from ws/server.py
            "last_events": _debug_mod.log.get_ring_snapshot()[-50:],
            "latency": {"p50_ms": None, "p95_ms": None},  # TODO(M3): real latency tracking
        }

    # ------------------------------------------------------------------
    # WebSocket: /ws/audio
    # ------------------------------------------------------------------

    @app.websocket("/ws/audio")
    async def ws_audio(websocket: WebSocket) -> None:
        await audio_ws_handler(websocket)

    return app


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def run() -> None:
    cfg: Config = load_config()
    port = cfg.app.server.backend_port
    uvicorn.run(
        "mojo.main:create_app",
        factory=True,
        host="127.0.0.1",
        port=port,
        log_config=None,  # suppress uvicorn's own logging; mojo.debug handles output
        reload=False,
    )
