export const ISLAND_RADIUS = 4;
export const LOOP_BARS = 8;
export const STEPS_PER_BAR = 4;
export const LOOP_STEPS = LOOP_BARS * STEPS_PER_BAR;
export const MAX_PLANTS = 12;
export const MAX_SIMULTANEOUS_VOICES = 4;
export const MAX_VOICES_PER_STEP = MAX_SIMULTANEOUS_VOICES;
export const DEFAULT_TEMPO = 84;
export const MIN_TEMPO = 60;
export const MAX_TEMPO = 120;

export const PLANT_SPECIES = ["bell", "reed", "mushroom", "grass"] as const;
export type PlantSpecies = (typeof PLANT_SPECIES)[number];

// C major pentatonic, spanning almost two octaves.
export const PENTATONIC_MIDI = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84] as const;

export type PlantCoordinates = {
  x: number;
  z: number;
};

export type PlantMusicPosition = {
  midi: (typeof PENTATONIC_MIDI)[number];
  step: number;
};

const TAU = Math.PI * 2;

function wrap(value: number, length: number): number {
  return ((value % length) + length) % length;
}

/**
 * Distance from the island center selects a pentatonic pitch; angle selects
 * one of 32 quarter-note positions across an eight-bar loop.
 */
export function positionToMusic(
  { x, z }: PlantCoordinates,
  radius = ISLAND_RADIUS,
): PlantMusicPosition {
  const safeRadius = Math.max(radius, Number.EPSILON);
  const rawDistance = Math.hypot(x, z);
  const distance = Math.min(rawDistance / safeRadius, 1);
  const noteIndex = Math.round(distance * (PENTATONIC_MIDI.length - 1));
  const angle = wrap(Math.atan2(z, x), TAU);
  const step = rawDistance < 0.25
    ? 0
    : Math.floor((angle / TAU) * LOOP_STEPS) % LOOP_STEPS;

  return { midi: PENTATONIC_MIDI[noteIndex], step };
}

/** Convert an eight-bar loop step to Tone.Transport's bar:beat:sixteenth form. */
export function stepToTransportPosition(step: number): string {
  const safeStep = wrap(Math.floor(step), LOOP_STEPS);
  const bar = Math.floor(safeStep / STEPS_PER_BAR);
  const beat = safeStep % STEPS_PER_BAR;

  return `${bar}:${beat}:0`;
}

export function nextLoopStep(step: number): number {
  return wrap(Math.floor(step) + 1, LOOP_STEPS);
}

export function stepProgress(
  elapsedSeconds: number,
  stepStartedAtSeconds: number,
  tempo = DEFAULT_TEMPO,
): number {
  const beatDuration = 60 / Math.max(1, tempo);
  return Math.max(0, Math.min((elapsedSeconds - stepStartedAtSeconds) / beatDuration, 1));
}

export function loopTurnForStep(step: number, progress = 0): number {
  const safeProgress = Math.max(0, Math.min(progress, 1));
  return (wrap(Math.floor(step), LOOP_STEPS) + safeProgress) / LOOP_STEPS;
}

/** Convert MIDI pitch numbers to hertz for Tone instruments. */
export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function voiceBudget(
  activeUntil: readonly number[],
  scheduledAt: number,
  maxVoices = MAX_SIMULTANEOUS_VOICES,
): { activeUntil: number[]; available: number } {
  const stillPlaying = activeUntil.filter((releaseAt) => releaseAt > scheduledAt);
  return {
    activeUntil: stillPlaying,
    available: Math.max(0, maxVoices - stillPlaying.length),
  };
}

export type StepPlant = PlantCoordinates & {
  id: string;
  midi: number;
  step: number;
  species: PlantSpecies;
};

export function plantsForStep(
  plants: readonly StepPlant[],
  step: number,
  maxVoices = MAX_VOICES_PER_STEP,
  rotation = 0,
): readonly StepPlant[] {
  const matching = plants.filter((plant) => plant.step === step);
  if (matching.length === 0) return [];

  const offset = ((Math.floor(rotation) % matching.length) + matching.length) % matching.length;
  const rotated = matching.slice(offset).concat(matching.slice(0, offset));
  return rotated.slice(0, maxVoices);
}

/** Resolve firefly landings in arrival order, ignoring stale or duplicate IDs. */
export function plantsForLandings(
  plants: readonly StepPlant[],
  landingIds: readonly string[],
  maxVoices = MAX_VOICES_PER_STEP,
): readonly StepPlant[] {
  if (maxVoices <= 0) return [];
  const plantsById = new Map(plants.map((plant) => [plant.id, plant]));
  const seen = new Set<string>();
  const landed: StepPlant[] = [];

  for (const id of landingIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const plant = plantsById.get(id);
    if (plant) landed.push(plant);
    if (landed.length >= maxVoices) break;
  }

  return landed;
}
