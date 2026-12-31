import type { GardenPlant } from "./garden-store";
import {
  DEFAULT_TEMPO,
  MAX_VOICES_PER_STEP,
  midiToFrequency,
  nextLoopStep,
  plantsForStep,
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

  const masterFilter = new Tone.Filter(mood === "night" ? 5_800 : 10_000, "lowpass")
    .toDestination();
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
    envelope: { attack: 0.2, decay: 0.42, sustain: 0.48, release: 1.15 },
    modulation: { type: "sine" },
    modulationEnvelope: { attack: 0.12, decay: 0.48, sustain: 0.32, release: 0.8 },
  }).connect(masterFilter);
  reedSynth.maxPolyphony = MAX_VOICES_PER_STEP;
  reedSynth.volume.value = -10;

  let step = 0;
  const eventId = transport.scheduleRepeat((time) => {
    const safeStep = step;
    const playing = plantsForStep(readPlants(), safeStep, MAX_VOICES_PER_STEP);

    for (const plant of playing) {
      const synth = plant.species === "reed" ? reedSynth : bellSynth;
      synth.triggerAttackRelease(
        midiToFrequency(plant.midi),
        plant.species === "reed" ? "2n" : "8n",
        time,
        plant.species === "reed" ? 0.4 : 0.42,
      );
    }

    Tone.getDraw().schedule(() => {
      onDraw({
        step: safeStep,
        plantIds: playing.map((plant) => plant.id),
        species: [...new Set(playing.map((plant) => plant.species))],
      });
    }, time);

    step = nextLoopStep(step);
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
      masterFilter.dispose();
    },
  };
}
