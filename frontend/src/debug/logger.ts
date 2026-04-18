/**
 * Central logger for the Mojo frontend. Single entry point for all diagnostic output.
 *
 * API:
 *   log.debug(module, event, ctx?)
 *   log.info(module, event, ctx?)
 *   log.warn(module, event, ctx?)
 *   log.error(module, event, err, ctx?)
 *
 * Sinks: console (guarded below) + in-memory ring buffer.
 * Level + sink + per-module overrides read from config after initLogger() is called.
 * Before initLogger(), defaults to level="info", sink="stdout+ring", ring_size=2000.
 *
 * The ONLY place in the codebase where console.* is allowed (inline disable below).
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  ts: number;          // Unix ms
  level: LogLevel;
  module: string;
  event: string;
  ctx?: Record<string, unknown>;
  err?: unknown;
}

interface LoggerConfig {
  level: LogLevel;
  sink: "stdout" | "ring" | "stdout+ring";
  ringSize: number;
  modules: Record<string, LogLevel>;
}

// ---------------------------------------------------------------------------
// Level ordering
// ---------------------------------------------------------------------------

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

function levelEnabled(effective: LogLevel, entry: LogLevel): boolean {
  return LEVEL_ORDER[entry] >= LEVEL_ORDER[effective];
}

// ---------------------------------------------------------------------------
// Ring buffer
// ---------------------------------------------------------------------------

class RingBuffer {
  private buf: LogEntry[];
  private head = 0;
  private count = 0;

  constructor(private readonly capacity: number) {
    this.buf = new Array<LogEntry>(capacity);
  }

  push(entry: LogEntry): void {
    this.buf[this.head] = entry;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  /** Return entries newest-first, up to `n`. */
  last(n: number): LogEntry[] {
    const take = Math.min(n, this.count);
    const result: LogEntry[] = [];
    for (let i = 1; i <= take; i++) {
      const idx = (this.head - i + this.capacity) % this.capacity;
      const entry = this.buf[idx];
      if (entry !== undefined) result.push(entry);
    }
    return result;
  }

  all(): LogEntry[] {
    return this.last(this.count);
  }

  resize(newCapacity: number): void {
    const existing = this.all();
    this.buf = new Array<LogEntry>(newCapacity);
    this.head = 0;
    this.count = 0;
    for (const entry of existing.slice(-newCapacity)) {
      this.push(entry);
    }
  }
}

// ---------------------------------------------------------------------------
// Logger implementation
// ---------------------------------------------------------------------------

class MojoLogger {
  private cfg: LoggerConfig = {
    level: "info",
    sink: "stdout+ring",
    ringSize: 2000,
    modules: {},
  };
  private ring: RingBuffer = new RingBuffer(2000);

  /** Call once at boot, after loadConfig() resolves. */
  init(cfg: LoggerConfig): void {
    this.cfg = cfg;
    this.ring.resize(cfg.ringSize);
  }

  private effectiveLevel(module: string): LogLevel {
    return this.cfg.modules[module] ?? this.cfg.level;
  }

  private emit(entry: LogEntry): void {
    if (!levelEnabled(this.effectiveLevel(entry.module), entry.level)) return;

    if (this.cfg.sink !== "ring") {
      // eslint-disable-next-line no-console
      const fn =
        entry.level === "error"
          ? console.error
          : entry.level === "warn"
            ? console.warn
            : console.log;
      const prefix = `[mojo:${entry.module}] ${entry.event}`;
      if (entry.err !== undefined) {
        fn(prefix, entry.ctx ?? {}, entry.err);
      } else {
        fn(prefix, entry.ctx ?? {});
      }
    }

    if (this.cfg.sink !== "stdout") {
      this.ring.push(entry);
    }
  }

  debug(module: string, event: string, ctx?: Record<string, unknown>): void {
    this.emit({ ts: Date.now(), level: "debug", module, event, ctx });
  }

  info(module: string, event: string, ctx?: Record<string, unknown>): void {
    this.emit({ ts: Date.now(), level: "info", module, event, ctx });
  }

  warn(module: string, event: string, ctx?: Record<string, unknown>): void {
    this.emit({ ts: Date.now(), level: "warn", module, event, ctx });
  }

  error(
    module: string,
    event: string,
    err: unknown,
    ctx?: Record<string, unknown>
  ): void {
    this.emit({ ts: Date.now(), level: "error", module, event, ctx, err });
  }

  /** Read the ring buffer — used by DebugOverlay and useMojo(). */
  getEntries(n = 20): LogEntry[] {
    return this.ring.last(n);
  }

  getAllEntries(): LogEntry[] {
    return this.ring.all();
  }
}

// ---------------------------------------------------------------------------
// Singleton export
// ---------------------------------------------------------------------------

export const log = new MojoLogger();

/**
 * Convenience initialiser — call this in main.tsx after loadConfig() resolves.
 * Translates MojoConfig.app.logging into the internal LoggerConfig shape.
 */
export function initLogger(opts: {
  level: LogLevel;
  sink: "stdout" | "ring" | "stdout+ring";
  ringSize: number;
  modules: Record<string, LogLevel>;
}): void {
  log.init(opts);
}
