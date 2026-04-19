/**
 * Reconnecting WebSocket client.
 * Connects to ws://localhost:{backend_port}/ws/audio.
 * Binary frames encoded/decoded with msgpackr.
 *
 * Usage:
 *   const ws = createWsClient(backendPort, sampleRate);
 *   ws.connect();
 *   ws.send({ type: "audio_frame", payload: { ... } });
 *   const unsub = ws.on("beat", handler);
 */
import { Packr, Unpackr } from "msgpackr";
import { create } from "zustand";
import { log } from "@/debug/logger";
import {
  InboundMessageSchema,
  type OutboundMessage,
} from "@/ws/schema";

// ---------------------------------------------------------------------------
// WS status store (Zustand)
// ---------------------------------------------------------------------------

export type WsStatus = "connecting" | "open" | "closed" | "reconnecting";

interface WsStatusStore {
  status: WsStatus;
  setStatus: (s: WsStatus) => void;
}

export const useWsStatusStore = create<WsStatusStore>()((set) => ({
  status: "closed",
  setStatus: (status) => set({ status }),
}));

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type MessageHandler = (payload: unknown) => void;

export interface WsClient {
  /** Initiate the connection (called automatically on createWsClient). */
  connect: () => void;
  /** Send an outbound message. Drops if not open. */
  send: (msg: OutboundMessage) => void;
  /** Subscribe to an inbound message type. Returns unsubscribe function. */
  on: (type: string, handler: MessageHandler) => () => void;
  /** Current connection status. */
  getStatus: () => WsStatus;
  /** Tear down permanently — stop reconnecting. */
  dispose: () => void;
}

// ---------------------------------------------------------------------------
// Constants (structural to WS reconnect, not application-tunable)
// ---------------------------------------------------------------------------

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
const BACKOFF_MULTIPLIER = 2;

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createWsClient(
  backendPort: number,
  sampleRate: number,
  clientVersion = "1.0.0"
): WsClient {
  const packr = new Packr({ structuredClone: false });
  const unpackr = new Unpackr({ largeBigIntToFloat: true });

  let socket: WebSocket | null = null;
  let disposed = false;
  let backoffMs = INITIAL_BACKOFF_MS;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let welcomed = false;

  const handlers = new Map<string, Set<MessageHandler>>();

  function wsUrl(): string {
    return `ws://localhost:${backendPort}/ws/audio`;
  }

  function setStatus(s: WsStatus): void {
    useWsStatusStore.getState().setStatus(s);
  }

  function getStatus(): WsStatus {
    return useWsStatusStore.getState().status;
  }

  function sendHello(): void {
    if (socket === null || socket.readyState !== WebSocket.OPEN) return;
    const helloMsg: OutboundMessage = {
      type: "hello",
      payload: { client_version: clientVersion, sample_rate: sampleRate },
    };
    const encoded = packr.pack(helloMsg);
    socket.send(encoded);
    log.debug("ws.client", "hello_sent", { clientVersion, sampleRate });
  }

  function dispatch(type: string, payload: unknown): void {
    const set = handlers.get(type);
    if (set !== undefined) {
      for (const h of set) h(payload);
    }
  }

  function connect(): void {
    if (disposed) return;
    welcomed = false;
    setStatus("connecting");
    log.debug("ws.client", "connecting", { url: wsUrl() });

    const ws = new WebSocket(wsUrl());
    ws.binaryType = "arraybuffer";
    socket = ws;

    ws.onopen = () => {
      log.info("ws.client", "connected", { backendPort });
      backoffMs = INITIAL_BACKOFF_MS;
      sendHello();
      // Status becomes "open" after welcome is received.
    };

    ws.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
      let parsed: unknown;
      try {
        parsed = unpackr.unpack(new Uint8Array(ev.data));
      } catch (err) {
        log.error("ws.client", "decode_error", err);
        return;
      }

      const result = InboundMessageSchema.safeParse(parsed);
      if (!result.success) {
        log.warn("ws.client", "unknown_message", {
          error: result.error.message,
        });
        return;
      }

      const msg = result.data;

      if (msg.type === "welcome" && !welcomed) {
        welcomed = true;
        setStatus("open");
        log.info("ws.client", "welcomed", { payload: msg.payload });
      }

      dispatch(msg.type, msg.payload);
    };

    ws.onclose = (ev) => {
      log.warn("ws.client", "closed", { code: ev.code, reason: ev.reason });
      socket = null;
      welcomed = false;
      if (!disposed) {
        setStatus("reconnecting");
        scheduleReconnect();
      } else {
        setStatus("closed");
      }
    };

    ws.onerror = () => {
      log.warn("ws.client", "socket_error");
      // onclose fires right after — reconnect happens there.
    };
  }

  function scheduleReconnect(): void {
    if (disposed || reconnectTimer !== null) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      backoffMs = Math.min(backoffMs * BACKOFF_MULTIPLIER, MAX_BACKOFF_MS);
      connect();
    }, backoffMs);
    log.debug("ws.client", "reconnect_scheduled", { backoffMs });
  }

  function send(msg: OutboundMessage): void {
    if (
      socket === null ||
      socket.readyState !== WebSocket.OPEN ||
      !welcomed
    ) {
      log.warn("ws.client", "send_dropped_not_open", { type: msg.type });
      return;
    }
    const encoded = packr.pack(msg);
    socket.send(encoded);
  }

  function on(type: string, handler: MessageHandler): () => void {
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type)!.add(handler);
    return () => handlers.get(type)?.delete(handler);
  }

  function dispose(): void {
    disposed = true;
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    socket?.close();
    socket = null;
    handlers.clear();
    setStatus("closed");
    log.info("ws.client", "disposed");
  }

  // Auto-connect on creation.
  connect();

  return { connect, send, on, getStatus, dispose };
}
