from __future__ import annotations

import numpy as np

from mojo.config import ModelEntryConfig


class BeatNetWrapper:
    """
    Thin wrapper around the BeatNet causal beat tracker.

    Interface contract (ModelRegistry expects this shape on all wrappers):
        __init__(config: ModelEntryConfig) → loads weights, sets device
        warmup() → runs a dummy tensor through the model (warms up MPS/CPU JIT)
        infer(pcm: np.ndarray) → dict with beat prediction fields

    # TODO(M3): Implement full BeatNet integration.
    #   1. Instantiate BeatNet.BeatNet(1, "PF", ...) in causal / online mode.
    #   2. Honour config.backend (mps vs cpu) via torch.backends.mps.is_available().
    #   3. warmup(): feed 2s of silence (np.zeros) through the model.
    #   4. infer(): return {bpm, confidence, next_beat_t_unix_ms}.
    #   See .claude/03_ml_models.md "BeatNet causal mode" for output contract.
    """

    def __init__(self, config: ModelEntryConfig) -> None:
        self._config = config
        # TODO(M3): load BeatNet model weights from config.weight_path

    def warmup(self) -> None:
        # TODO(M3): run a dummy 2s silent tensor through the model
        raise NotImplementedError("BeatNetWrapper.warmup not implemented — see TODO(M3)")

    def infer(self, pcm: np.ndarray) -> dict[str, object]:
        """
        Run online beat tracking on a new 100ms PCM chunk.

        Args:
            pcm: float32 mono array at 22050 Hz (resampled from 48000 by caller).

        Returns:
            dict with keys: bpm (float), confidence (float), next_beat_t_unix_ms (int | None)
        """
        # TODO(M3): real inference
        raise NotImplementedError("BeatNetWrapper.infer not implemented — see TODO(M3)")
