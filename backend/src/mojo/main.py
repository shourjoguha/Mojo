from __future__ import annotations

import time
from contextlib import asynccontextmanager
from typing import AsyncIterator

import uvicorn
from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware

from mojo import __version__
from mojo.config import Config, load_config
from mojo.ws.server import audio_ws_handler, connection_count

import mojo.debug as _debug_mod

# ---------------------------------------------------------------------------
# App factory
# ---------------------------------------------------------------------------

_START_TIME = time.monotonic()


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    cfg: Config = load_config()
    _debug_mod.init(cfg)

    # Warm up models
    from mojo.models.registry import ModelRegistry, set_registry
    registry = ModelRegistry(cfg)
    set_registry(registry)

    _debug_mod.log.info(
        "backend",
        "startup",
        {"version": __version__, "port": cfg.app.server.backend_port},
    )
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
    # CORS
    # ------------------------------------------------------------------

    frontend_origin = f"http://localhost:{cfg.app.server.frontend_port}"
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[frontend_origin, "http://localhost:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # ------------------------------------------------------------------
    # Health
    # ------------------------------------------------------------------

    @app.get("/health")
    async def health() -> dict[str, object]:
        from mojo.models.registry import get_registry
        registry = get_registry()
        enabled_models: list[str] = []
        if registry is not None:
            enabled_models = [
                name
                for name, st in registry.status().items()
                if st in ("loaded", "ready")
            ]
        return {
            "status": "ok",
            "version": __version__,
            "uptime_s": round(time.monotonic() - _START_TIME, 2),
            "enabled_models": enabled_models,
        }

    # ------------------------------------------------------------------
    # Debug snapshot
    # ------------------------------------------------------------------

    @app.get("/debug")
    async def debug() -> dict[str, object]:
        if cfg.app.debug.overlay_mode == "off":
            from fastapi import HTTPException
            raise HTTPException(status_code=404, detail="debug endpoint disabled")

        from mojo.models.registry import get_registry
        registry = get_registry()
        model_states: dict[str, str] = {}
        if registry is not None:
            model_states = registry.status()

        return {
            "version": __version__,
            "uptime_s": round(_debug_mod.log.uptime_s(), 2),
            "models": model_states,
            "ws_connections": connection_count(),
            "last_events": _debug_mod.log.get_ring_snapshot()[-50:],
            "latency": {"p50_ms": None, "p95_ms": None},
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
