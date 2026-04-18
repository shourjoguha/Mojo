/**
 * Mixamo animation scheduler — v2 stub.
 * Not enabled in v1. Throws on instantiation.
 *
 * TODO(M7+): Implement FBX clip loading, BPM time-warping, crossfade scheduler.
 * See .claude/04_dance_engine.md §Mixamo for full spec.
 */
import {
  registerScheduler,
  type DanceScheduler,
  type AudioState,
} from "@/dance/scheduler";

// ---------------------------------------------------------------------------
// Stub implementation
// ---------------------------------------------------------------------------

class MixamoScheduler implements DanceScheduler {
  readonly id = "mixamo";

  constructor() {
    throw new Error(
      "Mixamo scheduler is not enabled in v1. " +
        "Enable in v2 by implementing clip loading per .claude/04_dance_engine.md."
    );
  }

  // These are never reached — the constructor throws.
  // Signatures are required to satisfy the interface for TypeScript.
  setCharacter(_charId: string): void {
    throw new Error("not implemented");
  }
  updateState(_state: AudioState): void {
    throw new Error("not implemented");
  }
  tick(_dtMs: number): void {
    throw new Error("not implemented");
  }
  dispose(): void {
    throw new Error("not implemented");
  }
}

export function createMixamoScheduler(): DanceScheduler {
  return new MixamoScheduler();
}

// Registration is intentionally NOT called here in v1.
// Uncomment in v2 when implementation is ready:
// registerScheduler("mixamo", createMixamoScheduler);

// Prevent tree-shaking from removing the import (used in test parity checks).
void registerScheduler; // no-op reference
void MixamoScheduler;   // no-op reference
