import type { GardenPlant } from "./garden-store";
import {
  DEFAULT_TEMPO,
  LOOP_STEPS,
  MAX_PLANTS,
  MAX_SIMULTANEOUS_VOICES,
  MAX_VOICES_PER_STEP,
  midiToFrequency,
  nextLoopStep,
  plantsForStep,
  voiceBudget,
} from "./garden-music";
import type { PlantSpecies } from "./garden-music";

export type GardenMood = "day" | "night";

export type PlaybackTick = {
  step: number;
  plantIds: readonly string[];
  species: readonly PlantSpecies[];
};

export type GardenAudioOptions = {
  readPlants: () => readonly GardenPlant[];
  onDraw: (tick: PlaybackTick) => void;
  mood: GardenMood;
};

export type GardenAudioEngine = {
  dispose: () => void;
  setMood: (mood: GardenMood) => void;
};

/**
 * The transport owns musical timing. Draw callbacks mirror that audio clock
 * for visuals; this module has no React or Three.js dependency.
 */
export async function startGardenAudio(
  { readPlants, onDraw, mood }: GardenAudioOptions,
): Promise<GardenAudioEngine> {
  const Tone = await import("tone");
  await Tone.start();

  const transport = Tone.getTransport();
  transport.stop();
  transport.position = "0:0:0";
  transport.bpm.value = DEFAULT_TEMPO;

  const limiter = new Tone.Limiter(-1).toDestination();
  const masterFilter = new Tone.Filter(mood === "night" ? 5_800 : 10_000, "lowpass")
    .connect(limiter);
  const bellSynth = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3,
    modulationIndex: 10,
    oscillator: { type: "sine" },
    envelope: { attack: 0.006, decay: 0.22, sustain: 0, release: 0.8 },
    modulation: { type: "sine" },
    modulationEnvelope: { attack: 0.01, decay: 0.2, sustain: 0, release: 0.2 },
  }).connect(masterFilter);
  bellSynth.maxPolyphony = MAX_VOICES_PER_STEP;
  bellSynth.volume.value = -12;

  const reedSynth = new Tone.PolySynth(Tone.AMSynth, {
    harmonicity: 0.5,
    oscillator: { type: "sine" },
    envelope: { attack: 0.2, decay: 0.42, sustain: 0.48, release: 0.8 },
    modulation: { type: "sine" },
    modulationEnvelope: { attack: 0.12, decay: 0.48, sustain: 0.32, release: 0.8 },
  }).connect(masterFilter);
  reedSynth.maxPolyphony = MAX_VOICES_PER_STEP;
  reedSynth.volume.value = -14;

  const mushroomSynth = new Tone.PolySynth(Tone.MembraneSynth, {
    pitchDecay: 0.075,
    octaves: 1.8,
    oscillator: { type: "sine" },
    envelope: { attack: 0.002, decay: 0.32, sustain: 0, release: 0.08 },
  }).connect(masterFilter);
  mushroomSynth.maxPolyphony = MAX_VOICES_PER_STEP;
  mushroomSynth.volume.value = -8;

  const grassSynth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.002, decay: 0.085, sustain: 0, release: 0.045 },
  }).connect(masterFilter);
  grassSynth.maxPolyphony = MAX_VOICES_PER_STEP;
  grassSynth.volume.value = -15;

  let step = 0;
  let loopCount = 0;
  let activeVoiceEnds: number[] = [];
  const eventId = transport.scheduleRepeat((time) => {
    const safeStep = step;
    const candidates = plantsForStep(readPlants(), safeStep, MAX_PLANTS, loopCount);
    const budget = voiceBudget(activeVoiceEnds, time, MAX_SIMULTANEOUS_VOICES);
    activeVoiceEnds = budget.activeUntil;
    const playing = candidates.slice(0, budget.available);

    for (const plant of playing) {
      const midi = plant.midi - (plant.species === "mushroom" ? 12 : 0);
      const frequency = midiToFrequency(midi);
      let duration = 0.25;
      let release = 0.8;
      let velocity = 0.42;

      switch (plant.species) {
        case "bell":
          bellSynth.triggerAttackRelease(frequency, duration, time, velocity);
          break;
        case "reed":
          duration = 0.62;
          release = 0.8;
          velocity = 0.32;
          reedSynth.triggerAttackRelease(frequency, duration, time, velocity);
          break;
        case "mushroom":
          duration = 0.28;
          release = 0.1;
          velocity = 0.46;
          mushroomSynth.triggerAttackRelease(frequency, duration, time, velocity);
          break;
        case "grass":
          duration = 0.075;
          release = 0.045;
          velocity = 0.34;
          grassSynth.triggerAttackRelease(frequency, duration, time, velocity);
          break;
      }

      activeVoiceEnds.push(time + duration + release);
    }

    Tone.getDraw().schedule(() => {
      onDraw({
        step: safeStep,
        plantIds: playing.map((plant) => plant.id),
        species: [...new Set(playing.map((plant) => plant.species))],
      });
    }, time);

    step = nextLoopStep(step);
    if (step === 0) loopCount = (loopCount + 1) % LOOP_STEPS;
  }, "4n");

  transport.start();

  return {
    setMood: (nextMood) => {
      masterFilter.frequency.rampTo(nextMood === "night" ? 5_800 : 10_000, 0.8);
    },
    dispose: () => {
      transport.clear(eventId);
      transport.stop();
      bellSynth.dispose();
      reedSynth.dispose();
      mushroomSynth.dispose();
      grassSynth.dispose();
      masterFilter.dispose();
      limiter.dispose();
      activeVoiceEnds = [];
    },
  };
}
