from __future__ import annotations

import importlib
from typing import TYPE_CHECKING, Any

from mojo.config import Config

if TYPE_CHECKING:
    pass

import mojo.debug as _debug_mod

# Map from model name (as used in config.features) to the wrapper module + class.
_WRAPPER_MAP: dict[str, tuple[str, str]] = {
    "beatnet": ("mojo.models.beatnet", "BeatNetWrapper"),
    # TODO(M3+): add demucs, musicnn, etc. here as they land
}


class ModelRegistry:
    """
    Discovers, loads, and warms up ML model wrappers.

    Only models with their corresponding feature flag enabled in
    config.features are imported — disabled models cost zero RAM.

    # TODO(M3): Wire BeatNetWrapper into the registry and exercise warmup path.
    """

    def __init__(self, config: Config) -> None:
        self._config = config
        self._wrappers: dict[str, Any] = {}
        self._status: dict[str, str] = {}
        self._load_enabled()

    # ------------------------------------------------------------------
    # Public
    # ------------------------------------------------------------------

    def get(self, name: str) -> Any | None:
        """Return a loaded wrapper by name, or None if not loaded."""
        return self._wrappers.get(name)

    def status(self) -> dict[str, str]:
        """Mapping of model name → 'loaded' | 'disabled' | 'error'."""
        return dict(self._status)

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------

    def _load_enabled(self) -> None:
        features = self._config.app.features

        # Map feature flag names to wrapper keys
        feature_flags: dict[str, bool] = {
            "beatnet": features.beat_tracking,
            # TODO(M3+): "demucs": features.separation, "musicnn": features.genre_mood
        }

        for name, enabled in feature_flags.items():
            if not enabled:
                self._status[name] = "disabled"
                _debug_mod.log.debug("models.registry", "model_skipped", {"name": name})
                continue

            self._try_load(name)

    def _try_load(self, name: str) -> None:
        module_path, class_name = _WRAPPER_MAP[name]
        try:
            mod = importlib.import_module(module_path)
            cls = getattr(mod, class_name)

            # Build a minimal ModelEntryConfig for this model.
            # TODO(M3): pull full entry from models.toml once models.toml schema is populated.
            from mojo.config import ModelEntryConfig
            entry_cfg = ModelEntryConfig(name=name, version="unknown", enabled=True)

            wrapper = cls(entry_cfg)
            wrapper.warmup()
            self._wrappers[name] = wrapper
            self._status[name] = "loaded"
            _debug_mod.log.info("models.registry", "model_loaded", {"name": name})
        except NotImplementedError:
            # Expected during M0–M2 scaffold phase — warmup raises NotImplementedError.
            self._status[name] = "stub"
            _debug_mod.log.info(
                "models.registry",
                "model_stub",
                {"name": name, "reason": "not_yet_implemented"},
            )
        except Exception as exc:  # noqa: BLE001
            self._status[name] = "error"
            _debug_mod.log.error("models.registry", "model_load_failed", err=exc, ctx={"name": name})
