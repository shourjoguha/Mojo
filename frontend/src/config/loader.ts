/**
 * Config loader — fetch each /config/*.toml, parse with @ltd/j-toml, validate with Zod.
 * Called once before React mounts. Result is a frozen object; never put it in React state.
 *
 * TOML files are served as static assets:
 *   - Dev: Vite serves ../config/ via server.fs.allow + a /config/ alias.
 *   - Prod: Symlink or copy config/ into dist/config/ as part of build.
 */
import TOML from "@ltd/j-toml";
import {
  AppConfigSchema,
  AudioConfigSchema,
  DanceConfigSchema,
  MojoConfigSchema,
  VisualsConfigSchema,
  type MojoConfig,
} from "./schema";

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

async function fetchToml(path: string): Promise<unknown> {
  const res = await fetch(path);
  if (!res.ok) {
    throw new Error(
      `Failed to fetch config at ${path}: ${res.status} ${res.statusText}`
    );
  }
  const text = await res.text();
  // @ltd/j-toml parse — second arg `1` = allow multi-line strings
  return TOML.parse(text, 1, "\n") as unknown;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

let _config: Readonly<MojoConfig> | null = null;

/**
 * Load and validate all TOML config files. Must be called before React mounts.
 * Subsequent calls return the cached frozen object — safe to call multiple times
 * but only the first call performs network requests.
 */
export async function loadConfig(): Promise<Readonly<MojoConfig>> {
  if (_config !== null) return _config;

  const [appRaw, audioRaw, danceRaw, visualsRaw] = await Promise.all([
    fetchToml("/config/app.toml"),
    fetchToml("/config/audio.toml"),
    fetchToml("/config/dance.toml"),
    fetchToml("/config/visuals.toml"),
  ]);

  const app = AppConfigSchema.parse(appRaw);
  const audio = AudioConfigSchema.parse(audioRaw);
  const dance = DanceConfigSchema.parse(danceRaw);
  const visuals = VisualsConfigSchema.parse(visualsRaw);

  const composed = MojoConfigSchema.parse({ app, audio, dance, visuals });

  _config = Object.freeze(composed);
  return _config;
}

/**
 * Synchronous accessor — only valid after loadConfig() has resolved.
 * Throws if called before the async load completes.
 */
export function getConfig(): Readonly<MojoConfig> {
  if (_config === null) {
    throw new Error(
      "getConfig() called before loadConfig() resolved. " +
        "Ensure loadConfig() is awaited in main.tsx before mounting React."
    );
  }
  return _config;
}
