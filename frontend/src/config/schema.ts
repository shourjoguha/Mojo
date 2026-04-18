/**
 * Zod schemas mirroring the Python pydantic shapes in backend/src/mojo/config.py.
 * Schema parity is enforced by a backend test that compares key sets.
 * When adding a config key: edit the TOML, add here, add to pydantic, done.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// app.toml
// ---------------------------------------------------------------------------

const ServerSchema = z.object({
  frontend_port: z.number().int().positive(),
  backend_port: z.number().int().positive(),
});

const FeaturesSchema = z.object({
  vad_enabled: z.boolean(),
  beat_tracking: z.boolean(),
  separation: z.boolean(),
  genre_mood: z.boolean(),
  asr: z.boolean(),
  rpm_avatars: z.boolean(),
  spotify_overlay: z.boolean(),
});

const LoggingModulesSchema = z.record(
  z.enum(["debug", "info", "warn", "error"])
);

const LoggingSchema = z.object({
  level: z.enum(["debug", "info", "warn", "error"]),
  sink: z.enum(["stdout", "ring", "stdout+ring"]),
  ring_size: z.number().int().positive(),
  modules: LoggingModulesSchema.default({}),
});

const DebugSchema = z.object({
  overlay_mode: z.enum(["off", "available", "forced"]),
});

export const AppConfigSchema = z.object({
  server: ServerSchema,
  features: FeaturesSchema,
  logging: LoggingSchema,
  debug: DebugSchema,
});

// ---------------------------------------------------------------------------
// audio.toml
// ---------------------------------------------------------------------------

const CaptureSchema = z.object({
  sample_rate: z.number().int().positive(),
  echo_cancellation: z.boolean(),
  noise_suppression: z.boolean(),
  auto_gain_control: z.boolean(),
});

const VadSchema = z.object({
  model: z.string(),
  threshold: z.number().min(0).max(1),
  hangover_ms: z.number().int().nonnegative(),
});

const OnsetSchema = z.object({
  enabled: z.boolean(),
  method: z.string(),
  threshold: z.number().positive(),
});

const FeaturesSchema2 = z.object({
  fft_size: z.number().int().positive(),
  mel_bands: z.number().int().positive(),
  window: z.string(),
  onset: OnsetSchema,
});

const TransportSchema = z.object({
  opus_bitrate_kbps: z.number().int().positive(),
  chunk_ms: z.number().int().positive(),
});

const BehaviorSchema = z.object({
  visuals_react_during_speech: z.boolean(),
});

export const AudioConfigSchema = z.object({
  capture: CaptureSchema,
  vad: VadSchema,
  features: FeaturesSchema2,
  transport: TransportSchema,
  behavior: BehaviorSchema,
});

// ---------------------------------------------------------------------------
// dance.toml
// ---------------------------------------------------------------------------

const DanceStickSchema = z.object({
  hip_bounce_amp: z.number().min(0).max(1),
  arm_swing_amp: z.number().min(0),
  accent_on_onset: z.boolean(),
  idle_damp: z.number().min(0).max(1),
});

const DanceBaseSchema = z.object({
  default_character: z.string(),
  default_animation_set: z.string(),
  enabled_collections: z.array(z.string()),
  stick: DanceStickSchema,
});

export const DanceConfigSchema = z.object({
  dance: DanceBaseSchema,
});

// ---------------------------------------------------------------------------
// visuals.toml
// ---------------------------------------------------------------------------

const CameraSchema = z.object({
  default: z.enum(["orthographic", "perspective"]),
});

const FullscreenSchema = z.object({
  cursor_idle_hide_ms: z.number().int().nonnegative(),
});

const ParticlesPerfSchema = z.object({
  fps_min: z.number().int().positive(),
  degraded_instance_count: z.number().int().positive(),
});

const ParticlesPresetSchema = z.object({
  instance_count: z.number().int().positive(),
  palette: z.array(z.string()).min(1),
  onset_flash_decay_ms: z.number().int().positive(),
  speech_opacity_multiplier: z.number().min(0).max(1),
  perf: ParticlesPerfSchema,
});

const PresetsSchema = z.object({
  particles: ParticlesPresetSchema,
});

const VisualsBaseSchema = z.object({
  active_preset: z.string(),
  camera: CameraSchema,
  fullscreen: FullscreenSchema,
  presets: PresetsSchema,
});

export const VisualsConfigSchema = z.object({
  visuals: VisualsBaseSchema,
});

// ---------------------------------------------------------------------------
// Composite MojoConfig — the frozen object returned by loadConfig()
// ---------------------------------------------------------------------------

export const MojoConfigSchema = z.object({
  app: AppConfigSchema,
  audio: AudioConfigSchema,
  dance: DanceConfigSchema,
  visuals: VisualsConfigSchema,
});

export type MojoConfig = z.infer<typeof MojoConfigSchema>;
export type AppConfig = z.infer<typeof AppConfigSchema>;
export type AudioConfig = z.infer<typeof AudioConfigSchema>;
export type DanceConfig = z.infer<typeof DanceConfigSchema>;
export type VisualsConfig = z.infer<typeof VisualsConfigSchema>;
