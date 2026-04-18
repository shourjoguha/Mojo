/**
 * main.tsx — bootstrap entry point.
 * Order: loadConfig() → initLogger() → seed uiStore from config → mount React.
 * Nothing in React may run before loadConfig() resolves.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loadConfig } from "@/config/loader";
import { initLogger } from "@/debug/logger";
import { useUiStore } from "@/ui/store";
import App from "@/App";

async function bootstrap(): Promise<void> {
  // 1. Load and validate all TOML config files.
  const config = await loadConfig();

  // 2. Initialise the central logger with config values.
  //    This is the only place initLogger() is called.
  initLogger({
    level: config.app.logging.level,
    sink: config.app.logging.sink,
    ringSize: config.app.logging.ring_size,
    modules: config.app.logging.modules,
  });

  // 3. Seed uiStore with config-driven defaults (overrides the static fallbacks).
  const ui = useUiStore.getState();
  ui.setActivePreset(config.visuals.visuals.active_preset);
  ui.setActiveCharacter(config.dance.dance.default_character);
  ui.setActiveCollection(config.dance.dance.default_character);
  // Debug overlay initial visibility.
  ui.setDebugOverlayVisible(
    config.app.debug.overlay_mode === "forced"
  );

  // 4. Mount React.
  const rootEl = document.getElementById("root");
  if (rootEl === null) {
    throw new Error("Could not find #root element in index.html");
  }

  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

// Catch any bootstrap errors (config fetch failure, schema mismatch, etc.)
// and show a minimal error state in the DOM.
bootstrap().catch((err: unknown) => {
  const msg =
    err instanceof Error ? err.message : "Unknown bootstrap error";
  const rootEl = document.getElementById("root");
  if (rootEl !== null) {
    rootEl.textContent = `Mojo failed to start: ${msg}`;
    rootEl.style.cssText =
      "color:#EF4444;font-family:monospace;padding:24px;";
  }
  // One controlled console.error at the top-level bootstrap boundary.
  // eslint-disable-next-line no-console
  console.error("[mojo] bootstrap failed", err);
});
