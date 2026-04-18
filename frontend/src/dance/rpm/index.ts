/**
 * Ready Player Me avatar scheduler — v3 stub.
 * Not enabled in v1. Throws on instantiation.
 *
 * TODO(v3): Implement RPM OAuth flow, GLB import, bone retargeting.
 * See .claude/04_dance_engine.md §Ready Player Me for full spec.
 */
import { type DanceScheduler, type AudioState } from "@/dance/scheduler";

// ---------------------------------------------------------------------------
// Stub implementation
// ---------------------------------------------------------------------------

class RpmScheduler implements DanceScheduler {
  readonly id = "rpm";

  constructor() {
    throw new Error(
      "RPM scheduler is not enabled in v1. " +
        "Enable in v3 by implementing OAuth + GLB import per .claude/04_dance_engine.md."
    );
  }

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

export function createRpmScheduler(): DanceScheduler {
  return new RpmScheduler();
}

// Registration intentionally absent in v1/v2.
// Uncomment in v3:
// registerScheduler("rpm", createRpmScheduler);

void RpmScheduler; // no-op reference — prevents tree-shaking
