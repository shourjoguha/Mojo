from __future__ import annotations

import time
from collections import deque
from dataclasses import dataclass

import numpy as np

import mojo.debug as _debug_mod
from mojo.config import ModelEntryConfig

_BEATNET_SR = 22_050
_CHUNK_MS = 100
_CHUNK_SAMPLES = _BEATNET_SR * _CHUNK_MS // 1000  # 2205 samples at 22050 Hz

# BPM guard rails
_BPM_MIN = 60.0
_BPM_MAX = 200.0

# Rolling IBI window for BPM estimation
_IBI_WINDOW = 4

# Confidence threshold below which we suppress beat events
_CONFIDENCE_MIN = 0.1


# ---------------------------------------------------------------------------
# BeatEvent dataclass — output contract
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class BeatEvent:
    """A single detected beat with timing and tempo estimate."""

    at_unix_ms: int      # absolute Unix ms — slightly in the future for scheduling
    bpm: float           # current tempo estimate (60–200 BPM)
    confidence: float    # model confidence [0.0, 1.0]


# ---------------------------------------------------------------------------
# Wrapper
# ---------------------------------------------------------------------------


class BeatNetWrapper:
    """
    Thin wrapper around the BeatNet causal online beat tracker.

    Interface contract (ModelRegistry expects):
        __init__(config: ModelEntryConfig) → loads model
        warmup() → warms up model with silence
        infer(pcm_22k: np.ndarray) → list[BeatEvent]

    Beat events are emitted only on *new* beats (last emitted frame index is
    tracked to avoid duplicates). BPM is derived from a rolling mean of the
    last _IBI_WINDOW inter-beat intervals, clamped to [60, 200].
    """

    def __init__(self, config: ModelEntryConfig) -> None:
        self._config = config
        self._model: object | None = None

        # Per-stream state
        self._stream_anchor_ts_ms: int | None = None   # unix ms of first frame
        self._frame_index: int = 0                     # 100ms chunks processed
        self._last_emitted_beat_frame: int = -1        # dedup guard
        self._ibi_history: deque[float] = deque(maxlen=_IBI_WINDOW)
        self._last_beat_frame: int | None = None       # for IBI calculation

        self._load()

    # ------------------------------------------------------------------
    # Public
    # ------------------------------------------------------------------

    def warmup(self) -> None:
        """
        Push 2 seconds of silence through the model to warm up JIT / MPS caches.

        Raises:
            RuntimeError: If BeatNet is not installed or failed to load.
        """
        if self._model is None:
            raise RuntimeError(
                "BeatNet model not loaded — check install: pip install BeatNet"
            )

        silence = np.zeros(_BEATNET_SR * 2, dtype=np.float32)
        # Push in 100ms chunks
        chunk_size = _CHUNK_SAMPLES
        for start in range(0, len(silence), chunk_size):
            chunk = silence[start : start + chunk_size]
            if len(chunk) < chunk_size:
                chunk = np.pad(chunk, (0, chunk_size - len(chunk)))
            try:
                self._run_model(chunk)
            except Exception:  # noqa: BLE001 S110
                pass  # warmup failures are non-fatal

        _debug_mod.log.info("models.beatnet", "warmup_done")

    def infer(self, pcm_22k: np.ndarray, stream_anchor_ts_ms: int | None = None) -> list[BeatEvent]:
        """
        Run online beat tracking on one 100ms PCM chunk at 22050 Hz.

        Args:
            pcm_22k:             float32 mono array at 22050 Hz (~2205 samples).
            stream_anchor_ts_ms: Unix ms of the first frame in this stream.
                                 Set once on first call; subsequent values ignored.

        Returns:
            List of BeatEvent (usually 0 or 1 per chunk).
        """
        if self._model is None:
            return []

        if stream_anchor_ts_ms is not None and self._stream_anchor_ts_ms is None:
            self._stream_anchor_ts_ms = stream_anchor_ts_ms

        current_frame = self._frame_index
        self._frame_index += 1

        # Ensure correct length
        if len(pcm_22k) < _CHUNK_SAMPLES:
            pcm_22k = np.pad(pcm_22k.astype(np.float32), (0, _CHUNK_SAMPLES - len(pcm_22k)))
        else:
            pcm_22k = pcm_22k[:_CHUNK_SAMPLES].astype(np.float32)

        try:
            beat_frames = self._run_model(pcm_22k)
        except Exception as exc:  # noqa: BLE001
            _debug_mod.log.error("models.beatnet", "infer_failed", err=exc)
            return []

        if not beat_frames:
            return []

        events: list[BeatEvent] = []
        for beat_frame_idx in beat_frames:
            # Dedup: skip if we already emitted this beat frame
            if beat_frame_idx <= self._last_emitted_beat_frame:
                continue

            self._last_emitted_beat_frame = beat_frame_idx
            confidence = self._extract_confidence(beat_frame_idx)

            if confidence < _CONFIDENCE_MIN:
                continue

            # Compute IBI and BPM
            bpm = self._update_bpm(current_frame)

            # Predict when beat fires: anchor + frame_offset_ms + one beat ahead
            at_unix_ms = self._predict_beat_time_ms(current_frame, bpm)

            events.append(BeatEvent(
                at_unix_ms=at_unix_ms,
                bpm=bpm,
                confidence=confidence,
            ))

        return events

    def reset_stream(self) -> None:
        """Reset per-stream state for a new connection."""
        self._stream_anchor_ts_ms = None
        self._frame_index = 0
        self._last_emitted_beat_frame = -1
        self._ibi_history.clear()
        self._last_beat_frame = None

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------

    def _load(self) -> None:
        """Import and instantiate BeatNet. Sets self._model or leaves it None."""
        try:
            from BeatNet.BeatNet import BeatNet  # type: ignore[import-untyped]
        except ImportError:
            _debug_mod.log.warn(
                "models.beatnet",
                "import_failed",
                {"reason": "BeatNet not installed — run: pip install BeatNet"},
            )
            self._model = None
            return

        try:
            self._model = BeatNet(
                model=1,
                mode="online",
                inference_model="PF",
                plot=[],
                thread=False,
            )
            _debug_mod.log.info("models.beatnet", "model_loaded")
        except Exception as exc:  # noqa: BLE001
            _debug_mod.log.error("models.beatnet", "model_init_failed", err=exc)
            self._model = None

    def _run_model(self, chunk: np.ndarray) -> list[int]:
        """
        Feed one chunk to the BeatNet model and return beat frame indices.

        BeatNet's online API varies by version. We try the two known interfaces:
        - `process(audio)` → returns a beat grid or similar structure
        - `activation_extractor_online(audio)` → returns activations

        Returns a list of beat frame indices relative to the full stream.
        """
        if self._model is None:
            return []

        model = self._model

        # Try the primary online inference method
        result = None
        if hasattr(model, "process"):
            try:
                result = model.process(chunk)  # type: ignore[union-attr]
            except Exception:  # noqa: BLE001 S110
                pass

        if result is None and hasattr(model, "activation_extractor_online"):
            try:
                result = model.activation_extractor_online(chunk)  # type: ignore[union-attr]
            except Exception:  # noqa: BLE001 S110
                pass

        if result is None:
            return []

        return self._parse_beat_result(result)

    def _parse_beat_result(self, result: object) -> list[int]:
        """
        Extract beat frame indices from BeatNet output.

        BeatNet online mode returns beat timestamps in seconds or a dict.
        We convert to stream-relative frame indices.
        """
        # BeatNet online returns a numpy array of beat times in seconds,
        # or possibly a dict/list depending on version.
        if result is None:
            return []

        beat_times_s: list[float] = []

        if isinstance(result, np.ndarray):
            if result.ndim == 1 and len(result) > 0:
                # Array of beat times in seconds
                beat_times_s = result.tolist()
            elif result.ndim == 2 and result.shape[1] >= 1:
                # Rows of [time, ...] or beat position matrix
                beat_times_s = result[:, 0].tolist()
        elif isinstance(result, (list, tuple)) and len(result) > 0:
            # List of times or dicts
            first = result[0]
            if isinstance(first, (int, float)):
                beat_times_s = [float(x) for x in result]
            elif isinstance(first, dict) and "time" in first:
                beat_times_s = [float(x["time"]) for x in result]
        elif isinstance(result, dict):
            if "beats" in result:
                beat_times_s = list(result["beats"])

        # Convert seconds → stream frame index (each frame = 100ms = 0.1s)
        frames = [int(t / 0.1) for t in beat_times_s if t >= 0]
        # Deduplicate and sort
        return sorted(set(frames))

    def _extract_confidence(self, beat_frame_idx: int) -> float:  # noqa: ARG002
        """
        Return a confidence estimate for a beat.

        BeatNet PF (Particle Filter) mode does not always expose per-beat
        confidence scores in online mode; return a fixed value until the
        model exposes it via a known API.
        """
        return 0.8

    def _update_bpm(self, current_frame: int) -> float:
        """
        Update the rolling IBI history and return current BPM estimate.

        Uses inter-beat interval between successive detected beat frames.
        """
        if self._last_beat_frame is not None:
            ibi_frames = current_frame - self._last_beat_frame
            ibi_ms = ibi_frames * _CHUNK_MS
            if ibi_ms > 0:
                self._ibi_history.append(ibi_ms)

        self._last_beat_frame = current_frame

        if not self._ibi_history:
            return 120.0  # default before we have data

        mean_ibi_ms = sum(self._ibi_history) / len(self._ibi_history)
        bpm = 60_000.0 / mean_ibi_ms
        return float(np.clip(bpm, _BPM_MIN, _BPM_MAX))

    def _predict_beat_time_ms(self, current_frame: int, bpm: float) -> int:
        """
        Predict the absolute Unix ms timestamp for the *next* beat.

        next_beat = anchor + (current_frame * 100ms) + one_beat_interval_ms
        """
        anchor = self._stream_anchor_ts_ms
        if anchor is None:
            # Fall back to now + one beat ahead
            anchor = int(time.time() * 1000)

        frame_offset_ms = current_frame * _CHUNK_MS
        one_beat_ms = int(60_000.0 / bpm)
        return anchor + frame_offset_ms + one_beat_ms
