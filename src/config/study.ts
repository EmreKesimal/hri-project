// ---------------------------------------------------------------------------
// Study configuration - everything a researcher may want to tune lives here.
// Proposal sections referenced in comments (e.g. 5.4 = Experimental Design).
// ---------------------------------------------------------------------------

export type BinId = 'red' | 'blue' | 'yellow'
export type RobotId = 'A' | 'B' | 'C'
export type Policy = 'public' | 'private' | 'silent'
export type Lang = 'en' | 'tr'
/** 'uncontrolled': remote participants, where nobody assigns or checks who is in the room */
export type Bystander = 'present' | 'absent' | 'uncontrolled'
/** 'remote': texts do not refer to a researcher in the room */
export type Supervision = 'supervised' | 'remote'

export const BINS: BinId[] = ['red', 'blue', 'yellow']

export const BIN_COLORS: Record<BinId, string> = {
  red: '#c62828',
  blue: '#1d5fb8',
  yellow: '#f2b51d',
}

/** 5.4 Conditions: chest labels are fixed, each robot has one policy. */
export const ROBOT_POLICY: Record<RobotId, Policy> = {
  A: 'public', // headphones + room speakers
  B: 'private', // headphones only
  C: 'silent', // brief gaze toward the misplaced package, no speech
}
export const ROBOTS: RobotId[] = ['A', 'B', 'C']

/** Timing of the task and of the scripted robot responses (ms). */
export const TIMING = {
  /** Mild time pressure (5.4). When it runs out the package is logged as a timeout and moves on. */
  packageTimeLimitMs: 8000,
  /** Fall of a dropped package into the container (same for correct and incorrect placements). */
  dropMs: 380,
  /** Pause between packages. */
  interPackageMs: 650,
  /** All policies: robot gazes at the misplaced package this long after the drop. */
  errorGazeDelayMs: 450,
  /** Silent robot holds that gaze for this long, then returns to neutral posture. */
  silentGazeHoldMs: 1100,
  /** Public/private robots: speech onset after the drop (identical for A and B). */
  speechDelayMs: 1200,
  /** All policies: standard task feedback appears at this fixed interval after the error. */
  feedbackDelayMs: 4200,
  /** Feedback for a second error on the same package (no robot response). */
  repeatErrorFeedbackMs: 900,
  /** Gap between a robot leaving the workstation and the next one being called. */
  robotSwapGapMs: 2600,
}

export const TASK = {
  packagesPerBatch: 8,
  trainingPackages: 4,
  /** All robots introduce themselves through the headphones when they arrive (same sentence and channel, only the letter differs). */
  greetOnArrival: true,
  /** Robot responds only to the first error on a package; re-sort errors get standard feedback only. */
  respondToRepeatErrors: false,
  codeLength: 18,
}

/** Task settings that can differ between sessions (presets). Everything else is fixed. */
export interface StudyParams {
  packageTimeLimitMs: number
  packagesPerBatch: number
  /** 3 = each robot once, 6 = each robot twice (the study) */
  batches: 3 | 6
  trainingPackages: number
}

export const DEFAULT_PARAMS: StudyParams = {
  packageTimeLimitMs: TIMING.packageTimeLimitMs,
  packagesPerBatch: TASK.packagesPerBatch,
  batches: 6,
  trainingPackages: TASK.trainingPackages,
}

/** 'standard' sessions ran the study task as described in the README, 'custom' ones must not be pooled with them. */
export const variantOf = (p: StudyParams): 'standard' | 'custom' =>
  (Object.keys(DEFAULT_PARAMS) as (keyof StudyParams)[]).every((k) => p[k] === DEFAULT_PARAMS[k]) ? 'standard' : 'custom'

/** Rough session length for the consent text (the study: 20 minutes). */
export const estimatedMinutes = (p: StudyParams) => Math.max(5, Math.round(5 + p.batches * (p.packagesPerBatch * 0.25 + 0.5)))

/** Settings of a preset link (/s/<slug>), normalized by server/presets.mjs. */
export interface PresetConfig extends StudyParams {
  lang: Lang | 'ask'
  supervision: Supervision
  bystander: Bystander
  captions: boolean
  quality: 'high' | 'low'
  speakerVolume: number
  allowSingleOutput: boolean
  cbIndex: number | null
}

export const APP_VERSION = '0.3.0'

// ---------------------------------------------------------------------------
// Sorting rules (5.1). Each rule names one character position and maps three
// visually similar characters to the three containers. Every code contains
// exactly one of the three characters at that position, so the answer is
// unambiguous, while the neighbouring positions are seeded with the other two
// characters to make careless counting costly.
//
// The rule is only shown before the batch, so the mappings avoid memory aids:
//   - no letter maps to a container whose colour starts with it
//     (EN: R/B/Y, TR: K/M/S),
//   - the three characters are never in alphabetical or numeric order when the
//     containers are read from left to right.
// ---------------------------------------------------------------------------
export interface SortingRule {
  id: string
  /** 1-based position. Negative counts from the end (-1 = last character). */
  position: number
  map: Record<BinId, string>
}

export const RULES: SortingRule[] = [
  { id: 'R1', position: 3, map: { red: 'P', blue: 'R', yellow: 'B' } },
  { id: 'R2', position: -1, map: { red: 'O', blue: 'Q', yellow: 'D' } },
  { id: 'R3', position: 1, map: { red: 'N', blue: 'W', yellow: 'M' } },
  { id: 'R4', position: 5, map: { red: '5', blue: 'S', yellow: '2' } },
  { id: 'R5', position: -2, map: { red: 'B', blue: '8', yellow: '3' } },
  { id: 'R6', position: 4, map: { red: 'I', blue: '7', yellow: '1' } },
]

export const TRAINING_RULE: SortingRule = { id: 'T', position: 1, map: { red: 'H', blue: 'T', yellow: 'A' } }

/** Filler characters - weighted toward look-alikes to keep attention demands up. */
export const FILLER_CHARS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789OQ8B3S5Z2IL1'

// ---------------------------------------------------------------------------
// Scene layout (metres). Shared by the 3D scene and the robot logic.
// ---------------------------------------------------------------------------
export const LAYOUT = {
  camera: { position: [0, 1.68, 1.0] as const, target: [0, 0.98, -0.55] as const, fov: 50 },
  benchTopY: 0.9,
  packageSpot: [0, 0, 0.2] as const, // y is computed from bench height
  packageSize: [0.36, 0.13, 0.25] as const,
  bins: {
    red: [-0.56, -0.24],
    blue: [0, -0.24],
    yellow: [0.56, -0.24],
  } as Record<BinId, [number, number]>,
  binSize: [0.44, 0.21, 0.32] as const,
  /** Where the active robot stands: across the bench from the participant, left of centre. */
  workstation: [-0.95, -1.45] as [number, number],
  /** Heading of the active robot at the workstation: turned toward the participant. */
  workstationYaw: Math.atan2(0 - -0.95, 1.0 - -1.45),
  /** Uniform scale of the robot model (1 = 1.35 m tall). */
  robotScale: 1.08,
  docks: [
    [-2.5, -4.5],
    [0, -4.75],
    [2.5, -4.5],
  ] as [number, number][],
  trainerDock: [-5.2, -2.2] as [number, number],
}
