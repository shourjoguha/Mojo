/**
 * schema.test.ts — validate each WS message shape roundtrips through Zod.
 */
import { describe, it, expect } from "vitest";
import {
  HelloMessageSchema,
  AudioFrameMessageSchema,
  WelcomeMessageSchema,
  BeatMessageSchema,
  ModelStatusMessageSchema,
  ServerErrorMessageSchema,
  OutboundMessageSchema,
  InboundMessageSchema,
} from "./schema";

// ---------------------------------------------------------------------------
// Client → Server
// ---------------------------------------------------------------------------

describe("HelloMessageSchema", () => {
  it("parses valid hello", () => {
    const msg = {
      type: "hello",
      payload: { client_version: "1.0.0", sample_rate: 48000 },
    };
    const result = HelloMessageSchema.safeParse(msg);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.payload.sample_rate).toBe(48000);
    }
  });

  it("rejects missing client_version", () => {
    const msg = { type: "hello", payload: { sample_rate: 48000 } };
    expect(HelloMessageSchema.safeParse(msg).success).toBe(false);
  });
});

describe("AudioFrameMessageSchema", () => {
  it("parses valid audio_frame with opus encoding", () => {
    const msg = {
      type: "audio_frame",
      payload: {
        ts_unix_ms: Date.now(),
        opus_bytes: new Uint8Array([1, 2, 3]),
        is_speech: false,
        encoding: "opus",
      },
    };
    expect(AudioFrameMessageSchema.safeParse(msg).success).toBe(true);
  });

  it("parses valid audio_frame with pcm16 encoding", () => {
    const msg = {
      type: "audio_frame",
      payload: {
        ts_unix_ms: 1000,
        opus_bytes: new Uint8Array([0]),
        is_speech: false,
        encoding: "pcm16",
      },
    };
    expect(AudioFrameMessageSchema.safeParse(msg).success).toBe(true);
  });

  it("parses audio_frame without optional encoding field", () => {
    const msg = {
      type: "audio_frame",
      payload: {
        ts_unix_ms: 1000,
        opus_bytes: new Uint8Array([0]),
        is_speech: false,
      },
    };
    expect(AudioFrameMessageSchema.safeParse(msg).success).toBe(true);
  });

  it("rejects bad encoding value", () => {
    const msg = {
      type: "audio_frame",
      payload: {
        ts_unix_ms: 1000,
        opus_bytes: new Uint8Array([0]),
        is_speech: false,
        encoding: "aac",
      },
    };
    expect(AudioFrameMessageSchema.safeParse(msg).success).toBe(false);
  });
});

describe("OutboundMessageSchema discriminated union", () => {
  it("accepts hello", () => {
    const msg = {
      type: "hello",
      payload: { client_version: "1.0.0", sample_rate: 48000 },
    };
    expect(OutboundMessageSchema.safeParse(msg).success).toBe(true);
  });

  it("accepts audio_frame", () => {
    const msg = {
      type: "audio_frame",
      payload: {
        ts_unix_ms: 1000,
        opus_bytes: new Uint8Array([1]),
        is_speech: false,
      },
    };
    expect(OutboundMessageSchema.safeParse(msg).success).toBe(true);
  });

  it("rejects unknown type", () => {
    const msg = { type: "unknown_type", payload: {} };
    expect(OutboundMessageSchema.safeParse(msg).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Server → Client
// ---------------------------------------------------------------------------

describe("WelcomeMessageSchema", () => {
  it("parses valid welcome", () => {
    const msg = {
      type: "welcome",
      payload: { server_version: "1.0.0", enabled_models: ["beatnet"] },
    };
    const result = WelcomeMessageSchema.safeParse(msg);
    expect(result.success).toBe(true);
  });
});

describe("BeatMessageSchema", () => {
  it("parses valid beat", () => {
    const msg = {
      type: "beat",
      payload: { at_unix_ms: Date.now() + 500, bpm: 120, confidence: 0.9 },
    };
    expect(BeatMessageSchema.safeParse(msg).success).toBe(true);
  });

  it("rejects bpm <= 0", () => {
    const msg = {
      type: "beat",
      payload: { at_unix_ms: Date.now(), bpm: 0, confidence: 0.5 },
    };
    expect(BeatMessageSchema.safeParse(msg).success).toBe(false);
  });

  it("rejects confidence out of range", () => {
    const msg = {
      type: "beat",
      payload: { at_unix_ms: Date.now(), bpm: 120, confidence: 1.5 },
    };
    expect(BeatMessageSchema.safeParse(msg).success).toBe(false);
  });
});

describe("ModelStatusMessageSchema", () => {
  it("parses with optional detail", () => {
    const msg = {
      type: "model_status",
      payload: { name: "beatnet", state: "ready", detail: "loaded in 200ms" },
    };
    expect(ModelStatusMessageSchema.safeParse(msg).success).toBe(true);
  });

  it("parses without optional detail", () => {
    const msg = {
      type: "model_status",
      payload: { name: "beatnet", state: "loading" },
    };
    expect(ModelStatusMessageSchema.safeParse(msg).success).toBe(true);
  });
});

describe("ServerErrorMessageSchema", () => {
  it("parses valid error", () => {
    const msg = {
      type: "error",
      payload: { code: "BAD_HELLO", message: "missing client_version" },
    };
    expect(ServerErrorMessageSchema.safeParse(msg).success).toBe(true);
  });
});

describe("InboundMessageSchema discriminated union", () => {
  it("routes welcome correctly", () => {
    const msg = {
      type: "welcome",
      payload: { server_version: "1.0.0", enabled_models: [] },
    };
    const result = InboundMessageSchema.safeParse(msg);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.type).toBe("welcome");
  });

  it("routes beat correctly", () => {
    const msg = {
      type: "beat",
      payload: { at_unix_ms: 1000, bpm: 90, confidence: 0.8 },
    };
    const result = InboundMessageSchema.safeParse(msg);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.type).toBe("beat");
  });

  it("rejects unknown server message type", () => {
    const msg = { type: "unknown", payload: {} };
    expect(InboundMessageSchema.safeParse(msg).success).toBe(false);
  });
});
