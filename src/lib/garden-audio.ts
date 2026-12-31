import type { BellFlower } from "./garden-store";
import {
  DEFAULT_TEMPO,
  MAX_VOICES_PER_STEP,
  midiToFrequency,
  nextLoopStep,
  plantsForStep,
} from "./garden-music";

export type PlaybackTick = {
  step: number;
  plantIds: readonly string[];
};

export type GardenAudioOptions = {
  readPlants: () => readonly BellFlower[];
  onDraw: (tick: PlaybackTick) => void;
};

export type GardenAudioEngine = {
  dispose: () => void;
};

/**
 * The transport owns musical timing. Draw callbacks mirror that audio clock
 * for visuals; this module has no React or Three.js dependency.
 */
export async function startGardenAudio(
  { readPlants, onDraw }: GardenAudioOptions,
): Promise<GardenAudioEngine> {
  const Tone = await import("tone");
  await Tone.start();

  const transport = Tone.getTransport();
  transport.stop();
  transport.position = "0:0:0";
  transport.bpm.value = DEFAULT_TEMPO;

  const synth = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3,
    modulationIndex: 10,
    oscillator: { type: "sine" },
    envelope: { attack: 0.006, decay: 0.22, sustain: 0, release: 0.8 },
    modulation: { type: "sine" },
    modulationEnvelope: { attack: 0.01, decay: 0.2, sustain: 0, release: 0.2 },
  }).toDestination();
  synth.volume.value = -12;

  let step = 0;
  const eventId = transport.scheduleRepeat((time) => {
    const safeStep = step;
    const playing = plantsForStep(readPlants(), safeStep, MAX_VOICES_PER_STEP);

    for (const plant of playing) {
      synth.triggerAttackRelease(
        midiToFrequency(plant.midi),
        "8n",
        time,
        0.42,
      );
    }

    Tone.getDraw().schedule(() => {
      onDraw({ step: safeStep, plantIds: playing.map((plant) => plant.id) });
    }, time);

    step = nextLoopStep(step);
  }, "4n");

  transport.start();

  return {
    dispose: () => {
      transport.clear(eventId);
      transport.stop();
      synth.dispose();
    },
  };
}
