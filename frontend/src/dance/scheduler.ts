/**
 * DanceScheduler interface + collection registry.
 * See .claude/04_dance_engine.md for the full contract.
 *
 * Collections register themselves via registerScheduler().
 * useMojo() + DanceStage use the registry to instantiate the active scheduler.
 */
import type { AudioState } from "@/audio/store";

// Re-export AudioState so dance/* files don't need to import from audio/store directly.
export type { AudioState };

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

export interface DanceScheduler {
  /** Stable collection ID matching config.dance.enabled_collections entries. */
  readonly id: string;

  /** Switch to a different character skin / mesh. Called on UI change. */
  setCharacter(charId: string): void;

  /**
   * Called whenever the audioStore updates. Apply to internal state; do not
   * trigger Three.js mutations here — save that for tick().
   */
  updateState(state: AudioState): void;

  /**
   * Per-frame callback (called inside useFrame / requestAnimationFrame).
   * Apply oscillators, clip time-scaling, pose updates, etc.
   * @param dtMs — milliseconds since last frame
   */
  tick(dtMs: number): void;

  /** Release Three.js objects, mixer, clips. Called on collection swap. */
  dispose(): void;
}

export type SchedulerFactory = () => DanceScheduler;

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const _registry = new Map<string, SchedulerFactory>();

/**
 * Register a scheduler factory. Call this at module load time in each
 * collection's index.ts (e.g. dance/stick/index.ts).
 */
export function registerScheduler(id: string, factory: SchedulerFactory): void {
  _registry.set(id, factory);
}

/**
 * Instantiate the scheduler for the given collection ID.
 * Throws if the ID is not registered.
 */
export function createScheduler(id: string): DanceScheduler {
  const factory = _registry.get(id);
  if (factory === undefined) {
    throw new Error(
      `DanceScheduler: no factory registered for collection "${id}". ` +
        `Registered collections: ${[..._registry.keys()].join(", ")}`
    );
  }
  return factory();
}

/** IDs of all currently registered collections. */
export function registeredCollections(): string[] {
  return [..._registry.keys()];
}
