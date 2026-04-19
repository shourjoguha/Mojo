/**
 * main.tsx — bootstrap entry point.
 * Order: loadConfig() → initLogger() → seed uiStore from config → mount React.
 * Nothing in React may run before loadConfig() resolves.
 *
 * WS client and audio capture are instantiated after config loads.
 * Capture starts lazily on first user click (mic permission gate).
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loadConfig } from "@/config/loader";
import { initLogger } from "@/debug/logger";
import { useUiStore } from "@/ui/store";
import { createWsClient } from "@/ws/client";
import type { WsClient } from "@/ws/client";
import App from "@/App";

// Module-level WS client singleton — shared across the app.
let _wsClient: WsClient | null = null;

export function getWsClient(): WsClient | null {
  return _wsClient;
}

async function bootstrap(): Promise<void> {
  // 1. Load and validate all TOML config files.
  const config = await loadConfig();

  // 2. Initialise the central logger with config values.
  initLogger({
    level: config.app.logging.level,
    sink: config.app.logging.sink,
    ringSize: config.app.logging.ring_size,
    modules: config.app.logging.modules,
  });

  // 3. Seed uiStore with config-driven defaults.
  const ui = useUiStore.getState();
  ui.setActivePreset(config.visuals.visuals.active_preset);
  ui.setActiveCharacter(config.dance.dance.default_character);
  ui.setActiveCollection(config.dance.dance.default_character);
  ui.setDebugOverlayVisible(config.app.debug.overlay_mode === "forced");

  // 4. Create WS client (auto-connects; will retry until backend is up).
  _wsClient = createWsClient(
    config.app.server.backend_port,
    config.audio.capture.sample_rate
  );

  // 5. Mount React — pass config + wsClient via module scope (not React Context).
  const rootEl = document.getElementById("root");
  if (rootEl === null) {
    throw new Error("Could not find #root element in index.html");
  }

  createRoot(rootEl).render(
    <StrictMode>
      <App config={config} wsClient={_wsClient} />
    </StrictMode>
  );
}

bootstrap().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : "Unknown bootstrap error";
  const rootEl = document.getElementById("root");
  if (rootEl !== null) {
    rootEl.textContent = `Mojo failed to start: ${msg}`;
    rootEl.style.cssText = "color:#EF4444;font-family:monospace;padding:24px;";
  }
  // eslint-disable-next-line no-console
  console.error("[mojo] bootstrap failed", err);
});
