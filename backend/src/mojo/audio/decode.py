from __future__ import annotations

import numpy as np

import mojo.debug as _debug_mod

# ---------------------------------------------------------------------------
# Constants — derived from config defaults, but kept as module-level for
# the decode path which is hot and must not do config lookups per-frame.
# ---------------------------------------------------------------------------

_OPUS_SR = 48_000
_CHUNK_MS = 100
_FRAME_SAMPLES = _OPUS_SR * _CHUNK_MS // 1000  # 4800
_BEATNET_SR = 22_050


# ---------------------------------------------------------------------------
# Opus decode
# ---------------------------------------------------------------------------


def opus_to_pcm(frame: bytes, sr: int = _OPUS_SR) -> np.ndarray:
    """
    Decode a single raw Opus packet to a mono float32 PCM array at 48 kHz.

    Args:
        frame: Raw Opus bitstream bytes (one 100ms chunk, not OGG-wrapped).
        sr:    Expected sample rate. Must be 48000 for v1.

    Returns:
        float32 ndarray of shape (4800,) in the range [-1.0, 1.0].

    Raises:
        ValueError: If `sr` is not 48000.
        RuntimeError: If the Opus decoder fails.
    """
    if sr != _OPUS_SR:
        raise ValueError(f"Expected sr=48000, got {sr}")

    try:
        import opuslib  # type: ignore[import-untyped]
    except ImportError as exc:
        raise RuntimeError(
            "opuslib is not installed. Install it with: pip install opuslib"
        ) from exc

    try:
        dec = opuslib.Decoder(fs=_OPUS_SR, channels=1)
        # decode returns int16 bytes; frame_size must match encoder's 100ms window
        pcm_bytes: bytes = dec.decode(frame, frame_size=_FRAME_SAMPLES)
    except Exception as exc:  # noqa: BLE001
        _debug_mod.log.error("audio.decode", "opus_decode_failed", err=exc)
        raise RuntimeError(f"Opus decode failed: {exc}") from exc

    # Convert interleaved int16 bytes → int16 array → float32 in [-1, 1]
    pcm_i16 = np.frombuffer(pcm_bytes, dtype=np.int16)
    pcm_f32 = pcm_i16.astype(np.float32) / 32768.0

    # Guard: pad or truncate to exactly FRAME_SAMPLES
    if len(pcm_f32) < _FRAME_SAMPLES:
        pcm_f32 = np.pad(pcm_f32, (0, _FRAME_SAMPLES - len(pcm_f32)))
    elif len(pcm_f32) > _FRAME_SAMPLES:
        pcm_f32 = pcm_f32[:_FRAME_SAMPLES]

    return pcm_f32


def resample_for_beatnet(pcm_48k: np.ndarray) -> np.ndarray:
    """
    Resample a 48 kHz mono float32 array to 22050 Hz for BeatNet.

    Uses scipy.signal.resample_poly with the exact rational fraction
    22050/48000 = 147/320.

    Args:
        pcm_48k: float32 ndarray at 48000 Hz.

    Returns:
        float32 ndarray at 22050 Hz.
    """
    try:
        from scipy.signal import resample_poly  # type: ignore[import-untyped]
    except ImportError as exc:
        raise RuntimeError(
            "scipy is not installed. Install it with: pip install scipy"
        ) from exc

    # 22050 / 48000 = 147 / 320 (exact rational)
    resampled = resample_poly(pcm_48k, up=147, down=320)
    return resampled.astype(np.float32)
