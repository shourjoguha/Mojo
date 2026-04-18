/**
 * Reconnecting WebSocket client.
 * Connects to ws://localhost:{config.app.server.backend_port}/ws/events.
 * Binary frames encoded/decoded with msgpackr.
 *
 * Usage:
 *   const ws = createWsClient(config.app.server.backend_port);
 *   ws.onEvent(handler);
 *   ws.send({ type: 'client_hello', version: '0.1.0' });
 */
import { Packr, Unpackr } from "msgpackr";
import { log } from "@/debug/logger";
import {
  InboundMessageSchema,
  type InboundMessage,
  type OutboundMessage,
} from "@/ws/schema";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type WsStatus = "connecting" | "open" | "closed";
type EventHandler = (msg: InboundMessage) => void;

export interface WsClient {
  send: (msg: OutboundMessage) => void;
  onEvent: (handler: EventHandler) => () => void;
  getStatus: () => WsStatus;
  dispose: () => void;
}

// ---------------------------------------------------------------------------
// Constants (not configurable — structural to WS, not application-tunable)
// ---------------------------------------------------------------------------

const RECONNECT_DELAY_MS = 1500;
const MAX_RECONNECT_DELAY_MS = 30_000;
const BACKOFF_MULTIPLIER = 1.5;

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export function createWsClient(backendPort: number): WsClient {
  const packr = new Packr({ structuredClone: false });
  const unpackr = new Unpackr({ largeBigIntToFloat: true });

  let socket: WebSocket | null = null;
  let status: WsStatus = "closed";
  let disposed = false;
  let reconnectDelay = RECONNECT_DELAY_MS;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const handlers = new Set<EventHandler>();

  function url(): string {
    return `ws://localhost:${backendPort}/ws/events`;
  }

  function setStatus(s: WsStatus): void {
    status = s;
  }

  function connect(): void {
    if (disposed) return;
    setStatus("connecting");
    log.debug("ws.client", "connecting", { url: url() });

    const ws = new WebSocket(url());
    ws.binaryType = "arraybuffer";
    socket = ws;

    ws.onopen = () => {
      log.info("ws.client", "connected", { backendPort });
      setStatus("open");
      reconnectDelay = RECONNECT_DELAY_MS;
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
      for (const h of handlers) h(result.data);
    };

    ws.onclose = (ev) => {
      log.warn("ws.client", "closed", { code: ev.code, reason: ev.reason });
      setStatus("closed");
      socket = null;
      scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose fires right after onerror — log here, reconnect in onclose.
      log.warn("ws.client", "socket_error");
    };
  }

  function scheduleReconnect(): void {
    if (disposed) return;
    if (reconnectTimer !== null) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectDelay = Math.min(
        reconnectDelay * BACKOFF_MULTIPLIER,
        MAX_RECONNECT_DELAY_MS
      );
      connect();
    }, reconnectDelay);
  }

  function send(msg: OutboundMessage): void {
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      log.warn("ws.client", "send_dropped_not_open", { type: msg.type });
      return;
    }
    const encoded = packr.pack(msg);
    socket.send(encoded);
  }

  function onEvent(handler: EventHandler): () => void {
    handlers.add(handler);
    return () => handlers.delete(handler);
  }

  function getStatus(): WsStatus {
    return status;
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
    log.info("ws.client", "disposed");
  }

  // Initial connection.
  connect();

  return { send, onEvent, getStatus, dispose };
}
