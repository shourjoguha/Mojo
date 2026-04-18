# 04 — Dance Engine

Owner area: `frontend/src/dance/`.

## Concepts

- **Character** = skeleton + mesh. IDs: `stick`, `mixamo_y-bot`, `rpm_<avatar-id>`.
- **Animation collection** = set of clips (or procedural generators) tagged with `{genre, energy, bpm_base}`. IDs: `procedural_v1`, `mixamo_hiphop_pack`, `mixamo_house_pack`.
- **Scheduler** = module that, given current `AudioState` and a beat grid, plays the right animation on the current character at the right time.

Character and collection are chosen independently by the user. The scheduler handles the matrix of `(character, collection)` combinations — one implementation per `collection`, character-agnostic if skeletons are compatible.

## Interfaces

```ts
// shared AudioState shape (from audioStore)
interface AudioState {
  bpm: number | null;
  nextBeatTUnixMs: number | null;
  energy: number;          // 0..1 RMS-derived
  spectralCentroid: number;
  genre: string | null;    // v2
  mood: string | null;     // v2
  isSpeech: boolean;
}

interface DanceScheduler {
  id: string;              // collection id
  setCharacter(charId: string): void;
  updateState(s: AudioState): void;  // called whenever store updates
  tick(dtMs: number): void;          // per RAF frame
  dispose(): void;
}

interface Character {
  id: string;
  skeleton: THREE.Skeleton;
  root: THREE.Object3D;
  mesh: THREE.Object3D;    // for stick = Group of primitives
}
```

Scheduler and Character instances registered via `dance/registry.ts`. `useMojo()` returns `{ collections, characters, setCollection, setCharacter }`.

## Stick figure (v1)

No assets. Built procedurally:

- 15 joints: root, torso, head, L/R shoulder + elbow + hand, L/R hip + knee + foot.
- Segments = `THREE.Mesh` cylinders between joint positions.
- Each RAF frame, joint angles computed from a small set of oscillators:
  - hip vertical bounce: `amp * sin(2π * phase)` where `phase = (now - lastBeatT) / beatPeriod`.
  - arm swing: counter-phased sines.
  - head bob: eased.
- On `energy` high (≥0.6 RMS): amplify amplitudes + add snare-onset triggered accents.
- On `isSpeech`: scheduler switches to idle (minimal sway), amplitude damped to ~20%.

Config:
```toml
[dance.stick]
hip_bounce_amp = 0.15
arm_swing_amp  = 0.9
accent_on_onset = true
idle_damp = 0.2
```

## Mixamo (v2)

- User downloads desired FBX clips, drops into `assets/animations/mixamo/`.
- Each clip needs a sidecar JSON: `{clip.json: {genre, bpm_base, intensity}}`. A helper script `scripts/tag_mixamo.py` can assist but tagging is a one-time manual step per pack.
- Registry scans on boot. Missing JSON → clip skipped with warn log (not fatal).
- Skeleton: Mixamo Y-Bot rig. Retarget not needed if all clips share the same skeleton.
- Clip selection: pool by `genre`, bias by `|incoming_bpm - clip.bpm_base|` and `intensity ~ energy`.
- BPM sync: `action.timeScale = incoming_bpm / clip.bpm_base`. Clamp to `[0.75, 1.35]` — outside that range, pick a different clip instead of stretching.
- Beat phase: on collection load, pick an anchor beat in the clip (marked in sidecar `beat_offset_frames`). `action.play()` timed so that anchor lands on `nextBeatTUnixMs`.
- Crossfade on swap: `mixer.crossFadeTo(next, 0.5)`.

## Ready Player Me (v3)

- User clicks "Import RPM avatar" → opens RPM embed in modal → OAuth-free GLB URL returned → fetched to `~/.mojo/characters/rpm/<id>.glb`.
- RPM skeleton is a Mixamo superset; existing Mixamo clips retarget with bone-name mapping (`rpm_to_mixamo.json`).
- Otherwise reuses Mixamo scheduler.

## Collection toggle UI

`<CollectionToggle>` (shell component) reads `uiStore.enabledCollections` + `uiStore.activeCollection`, writes via `setCollection(id)`. Enabled list comes from `config.dance.enabled_collections` merged with runtime availability (e.g., if `mixamo` is enabled in config but no FBX files found → show disabled with tooltip).

## Non-goals

- Generative dance (EDGE/Bailando) in v1/v2. Moved to v3 maybe.
- Pose retargeting between non-Mixamo skeletons.
- Per-track choreography — everything is procedural / clip-shuffle.
- User-authored choreography.
