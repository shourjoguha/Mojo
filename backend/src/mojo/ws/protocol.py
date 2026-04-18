from __future__ import annotations

"""
WS message schemas — msgpack-encoded binary frames over /ws/audio.

Canonical spec: shared/schema/messages.md (source of truth).
This module mirrors that spec for the Python side only.

Message flow:
  client → server:  AudioFrame
  server → client:  BeatEvent | ModelStatusEvent

All messages carry a `type` field for dispatch. msgpack encoding uses
integer keys for compactness on the wire; the Python dicts here use
string keys for readability — encode/decode helpers translate.

# TODO(M1): Wire encode/decode helpers into ws/server.py once the full
#           audio pipeline is live. For now the dataclasses define the
#           contract only.
"""

from dataclasses import dataclass, field


# ---------------------------------------------------------------------------
# Client → Server
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class AudioFrame:
    """
    One 100ms Opus-encoded audio chunk from the browser.

    Attributes:
        ts:          Unix timestamp (ms, integer) of the frame start, as
                     measured by the browser AudioWorklet.
        opus_bytes:  Raw Opus packet bytes.
        is_speech:   True if Silero VAD flagged this window as speech.
                     Backend may skip BeatNet inference for speech frames.
    """

    ts: int
    opus_bytes: bytes
    is_speech: bool

    TYPE: str = field(default="audio_frame", init=False, repr=False)


# ---------------------------------------------------------------------------
# Server → Client
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class BeatEvent:
    """
    Emitted when BeatNet predicts a new beat.

    Attributes:
        at_ms:       Absolute Unix timestamp (ms) of the predicted beat.
                     This is typically in the near future — frontend
                     schedules dance keyframes against this time.
        bpm:         Current tempo estimate.
        confidence:  Model confidence [0..1].
    """

    at_ms: int
    bpm: float
    confidence: float

    TYPE: str = field(default="beat", init=False, repr=False)


@dataclass(frozen=True)
class ModelStatusEvent:
    """
    Sent when a model's load state changes (e.g. loaded, error, disabled).

    Attributes:
        name:   Snake-case model identifier, e.g. "beatnet".
        state:  One of: "loaded" | "disabled" | "error" | "stub".
    """

    name: str
    state: str

    TYPE: str = field(default="model_status", init=False, repr=False)


# ---------------------------------------------------------------------------
# Encode / decode helpers
# ---------------------------------------------------------------------------


def encode_beat_event(event: BeatEvent) -> dict[str, object]:
    """Serialize to a plain dict suitable for msgpack.packb()."""
    return {
        "type": BeatEvent.TYPE,
        "at_ms": event.at_ms,
        "bpm": event.bpm,
        "confidence": event.confidence,
    }


def encode_model_status(event: ModelStatusEvent) -> dict[str, object]:
    return {
        "type": ModelStatusEvent.TYPE,
        "name": event.name,
        "state": event.state,
    }


def decode_audio_frame(raw: dict[str, object]) -> AudioFrame:
    """Parse a decoded msgpack dict into an AudioFrame. Raises KeyError on bad input."""
    return AudioFrame(
        ts=int(raw["ts"]),  # type: ignore[arg-type]
        opus_bytes=bytes(raw["opus_bytes"]),  # type: ignore[arg-type]
        is_speech=bool(raw["is_speech"]),
    )
