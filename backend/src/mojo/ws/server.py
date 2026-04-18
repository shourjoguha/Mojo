from __future__ import annotations

from fastapi import WebSocket, WebSocketDisconnect

import mojo.debug as _debug_mod


async def audio_ws_handler(websocket: WebSocket) -> None:
    """
    WebSocket handler for /ws/audio.

    Accepts binary msgpack frames from the browser (AudioFrame messages)
    and will emit BeatEvent / ModelStatusEvent messages back.

    # TODO(M1/M2): After accepting, enter a receive loop:
    #   1. Receive binary frame.
    #   2. msgpack.unpackb(frame) → decode_audio_frame().
    #   3. If not is_speech: audio.decode.opus_to_pcm() → ModelRegistry.get("beatnet").infer().
    #   4. On beat prediction: msgpack.packb(encode_beat_event(...)) → websocket.send_bytes().
    #   See ws/protocol.py for message shapes and 02_audio_pipeline.md for the full flow.
    """
    await websocket.accept()
    client = websocket.client
    _debug_mod.log.info(
        "ws.server",
        "client_connected",
        {"host": client.host if client else "unknown", "port": client.port if client else 0},
    )

    try:
        while True:
            # Drain incoming frames without processing — stub for M0.
            # TODO(M2): replace with real frame decode + BeatNet dispatch.
            _data = await websocket.receive_bytes()
            _debug_mod.log.debug("ws.server", "frame_received", {"bytes": len(_data)})
    except WebSocketDisconnect:
        _debug_mod.log.info(
            "ws.server",
            "client_disconnected",
            {"host": client.host if client else "unknown"},
        )
