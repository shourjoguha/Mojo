from __future__ import annotations

import importlib
from typing import TYPE_CHECKING, Any

from mojo.config import Config

if TYPE_CHECKING:
    pass

import mojo.debug as _debug_mod

# Map from model name to the wrapper module + class.
_WRAPPER_MAP: dict[str, tuple[str, str]] = {
    "beatnet": ("mojo.models.beatnet", "BeatNetWrapper"),
    # TODO(M3+): add demucs, musicnn, etc. here as they land
}

# ---------------------------------------------------------------------------
# Module-level registry singleton — used by ws/server.py
# ---------------------------------------------------------------------------

_registry_instance: ModelRegistry | None = None


def set_registry(registry: ModelRegistry) -> None:
    """Store the registry singleton. Called once from main.py lifespan."""
    global _registry_instance  # noqa: PLW0603
    _registry_instance = registry


def get_registry() -> ModelRegistry | None:
    """Return the registry singleton, or None if not yet initialised."""
    return _registry_instance


class ModelRegistry:
    """
    Discovers, loads, and warms up ML model wrappers.

    Only models with their corresponding feature flag enabled in
    config.features are imported — disabled models cost zero RAM.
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
        if name not in _WRAPPER_MAP:
            _debug_mod.log.warn("models.registry", "unknown_model", {"name": name})
            self._status[name] = "error"
            return

        module_path, class_name = _WRAPPER_MAP[name]
        try:
            mod = importlib.import_module(module_path)
            cls = getattr(mod, class_name)

            # Find model entry config from models.toml registry list
            from mojo.config import ModelEntryConfig
            entry_cfg: ModelEntryConfig | None = None
            for entry in self._config.models.models.registry:
                if entry.name == name:
                    entry_cfg = entry
                    break
            if entry_cfg is None:
                entry_cfg = ModelEntryConfig(name=name, version="unknown", enabled=True)

            self._status[name] = "loading"
            wrapper = cls(entry_cfg)
            wrapper.warmup()
            self._wrappers[name] = wrapper
            self._status[name] = "loaded"
            _debug_mod.log.info("models.registry", "model_loaded", {"name": name})
        except NotImplementedError:
            # Expected during scaffold phase — warmup raises NotImplementedError.
            self._status[name] = "stub"
            _debug_mod.log.info(
                "models.registry",
                "model_stub",
                {"name": name, "reason": "not_yet_implemented"},
            )
        except Exception as exc:  # noqa: BLE001
            self._status[name] = "error"
            _debug_mod.log.error(
                "models.registry", "model_load_failed", err=exc, ctx={"name": name}
            )
