/**
 * WebSocket message schemas — mirrors shared/schema/messages.md.
 * Zod validates every inbound message; TypeScript types are derived automatically.
 *
 * Transport: binary msgpack. Envelope: { type: string, payload: object }.
 * All timestamps are Unix milliseconds (number).
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Envelope
// ---------------------------------------------------------------------------

export const EnvelopeSchema = z.object({
  type: z.string(),
  payload: z.record(z.unknown()),
});

export type Envelope = z.infer<typeof EnvelopeSchema>;

// ---------------------------------------------------------------------------
// Client → Server payloads
// ---------------------------------------------------------------------------

export const HelloPayloadSchema = z.object({
  client_version: z.string(),
  sample_rate: z.number().int().positive(),
});

export const AudioFramePayloadSchema = z.object({
  ts_unix_ms: z.number().int(),
  opus_bytes: z.instanceof(Uint8Array),
  is_speech: z.boolean(),
  /** "opus" (WebCodecs path) or "pcm16" (24kHz raw int16 fallback). */
  encoding: z.enum(["opus", "pcm16"]).optional(),
});

export const HelloMessageSchema = z.object({
  type: z.literal("hello"),
  payload: HelloPayloadSchema,
});

export const AudioFrameMessageSchema = z.object({
  type: z.literal("audio_frame"),
  payload: AudioFramePayloadSchema,
});

export const OutboundMessageSchema = z.discriminatedUnion("type", [
  HelloMessageSchema,
  AudioFrameMessageSchema,
]);

// ---------------------------------------------------------------------------
// Server → Client payloads
// ---------------------------------------------------------------------------

export const WelcomePayloadSchema = z.object({
  server_version: z.string(),
  enabled_models: z.array(z.string()),
});

export const BeatPayloadSchema = z.object({
  at_unix_ms: z.number(),
  bpm: z.number().positive(),
  confidence: z.number().min(0).max(1),
});

export const ModelStatusPayloadSchema = z.object({
  name: z.string(),
  state: z.enum(["loading", "ready", "error"]),
  detail: z.string().optional(),
});

export const ServerErrorPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
});

export const WelcomeMessageSchema = z.object({
  type: z.literal("welcome"),
  payload: WelcomePayloadSchema,
});

export const BeatMessageSchema = z.object({
  type: z.literal("beat"),
  payload: BeatPayloadSchema,
});

export const ModelStatusMessageSchema = z.object({
  type: z.literal("model_status"),
  payload: ModelStatusPayloadSchema,
});

export const ServerErrorMessageSchema = z.object({
  type: z.literal("error"),
  payload: ServerErrorPayloadSchema,
});

export const InboundMessageSchema = z.discriminatedUnion("type", [
  WelcomeMessageSchema,
  BeatMessageSchema,
  ModelStatusMessageSchema,
  ServerErrorMessageSchema,
]);

// ---------------------------------------------------------------------------
// TypeScript types
// ---------------------------------------------------------------------------

export type HelloPayload = z.infer<typeof HelloPayloadSchema>;
export type AudioFramePayload = z.infer<typeof AudioFramePayloadSchema>;
export type HelloMessage = z.infer<typeof HelloMessageSchema>;
export type AudioFrameMessage = z.infer<typeof AudioFrameMessageSchema>;
export type OutboundMessage = z.infer<typeof OutboundMessageSchema>;

export type WelcomePayload = z.infer<typeof WelcomePayloadSchema>;
export type BeatPayload = z.infer<typeof BeatPayloadSchema>;
export type ModelStatusPayload = z.infer<typeof ModelStatusPayloadSchema>;
export type ServerErrorPayload = z.infer<typeof ServerErrorPayloadSchema>;
export type WelcomeMessage = z.infer<typeof WelcomeMessageSchema>;
export type BeatMessage = z.infer<typeof BeatMessageSchema>;
export type ModelStatusMessage = z.infer<typeof ModelStatusMessageSchema>;
export type ServerErrorMessage = z.infer<typeof ServerErrorMessageSchema>;
export type InboundMessage = z.infer<typeof InboundMessageSchema>;
