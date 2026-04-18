/**
 * WebSocket message schemas — mirrors shared/schema/messages.md.
 * Zod validates every inbound message; TypeScript types are derived automatically.
 *
 * Message envelope: msgpack-encoded binary frame.
 * All timestamps are Unix milliseconds (number, not bigint).
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Upstream messages: Browser → Backend
// ---------------------------------------------------------------------------

export const AudioChunkMessageSchema = z.object({
  type: z.literal("audio_chunk"),
  /** Opus-encoded PCM, 100ms window, 48kHz mono. */
  data: z.instanceof(Uint8Array),
  /** Client-side Unix-ms when the chunk was captured. */
  capturedAtMs: z.number(),
});

export const ClientHelloSchema = z.object({
  type: z.literal("client_hello"),
  /** Semver string, e.g. "0.1.0". Used by backend to negotiate protocol. */
  version: z.string(),
});

// ---------------------------------------------------------------------------
// Downstream messages: Backend → Browser
// ---------------------------------------------------------------------------

/**
 * Beat event — emitted by BeatNet after processing each non-speech Opus chunk.
 * `nextBeatTUnixMs` is in the future; frontend schedules dancer keyframes on it.
 */
export const BeatEventSchema = z.object({
  type: z.literal("beat_event"),
  bpm: z.number().positive(),
  /** Absolute Unix-ms of the *next* predicted beat. */
  nextBeatTUnixMs: z.number(),
  /** BeatNet confidence 0..1. */
  confidence: z.number().min(0).max(1),
});

/**
 * Health / status message — sent once on connection + on model state change.
 */
export const BackendStatusSchema = z.object({
  type: z.literal("backend_status"),
  beatnet: z.enum(["loading", "ready", "error", "disabled"]),
  demucs: z.enum(["loading", "ready", "error", "disabled"]),
  uptime_s: z.number().nonnegative(),
});

/**
 * Error message — backend sends when it encounters a recoverable error.
 */
export const BackendErrorSchema = z.object({
  type: z.literal("backend_error"),
  code: z.string(),
  detail: z.string(),
});

// ---------------------------------------------------------------------------
// Discriminated union for inbound (downstream) messages
// ---------------------------------------------------------------------------

export const InboundMessageSchema = z.discriminatedUnion("type", [
  BeatEventSchema,
  BackendStatusSchema,
  BackendErrorSchema,
]);

export const OutboundMessageSchema = z.discriminatedUnion("type", [
  AudioChunkMessageSchema,
  ClientHelloSchema,
]);

// ---------------------------------------------------------------------------
// TypeScript types
// ---------------------------------------------------------------------------

export type AudioChunkMessage = z.infer<typeof AudioChunkMessageSchema>;
export type ClientHello = z.infer<typeof ClientHelloSchema>;
export type BeatEvent = z.infer<typeof BeatEventSchema>;
export type BackendStatus = z.infer<typeof BackendStatusSchema>;
export type BackendError = z.infer<typeof BackendErrorSchema>;
export type InboundMessage = z.infer<typeof InboundMessageSchema>;
export type OutboundMessage = z.infer<typeof OutboundMessageSchema>;
