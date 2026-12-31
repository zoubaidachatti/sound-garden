import type { GardenPlant } from "./garden-store";
import {
  LOOP_STEPS,
  MAX_TEMPO,
  MAX_PLANTS,
  MIN_TEMPO,
  MAX_SIMULTANEOUS_VOICES,
  MAX_VOICES_PER_STEP,
  midiToFrequency,
  nextLoopStep,
  plantsForLandings,
  plantsForStep,
  voiceBudget,
} from "./garden-music";
import type { PlantSpecies } from "./garden-music";

export type GardenMood = "day" | "night";
export type GardenPlaybackMode = "fireflies" | "loop";

export type PlaybackTick = {
  step: number;
  plantIds: readonly string[];
  species: readonly PlantSpecies[];
};

export type GardenAudioOptions = {
  readPlants: () => readonly GardenPlant[];
  onDraw: (tick: PlaybackTick) => void;
  mood: GardenMood;
  tempo: number;
  volume: number;
  muted: boolean;
  playbackMode: GardenPlaybackMode;
};

export type GardenAudioEngine = {
  dispose: () => void;
  setMood: (mood: GardenMood) => void;
  setMuted: (muted: boolean) => void;
  setTempo: (tempo: number) => void;
  setVolume: (volume: number) => void;
  setPlaybackMode: (mode: GardenPlaybackMode) => void;
  queueLanding: (plantId: string) => void;
};

/**
 * The transport owns musical timing. Draw callbacks mirror that audio clock
 * for visuals; this module has no React or Three.js dependency.
 */
export async function startGardenAudio(
  {
    readPlants,
    onDraw,
    mood,
    tempo,
    volume,
    muted: startMuted,
    playbackMode: startingMode,
  }: GardenAudioOptions,
): Promise<GardenAudioEngine> {
  const Tone = await import("tone");
  await Tone.start();

  const transport = Tone.getTransport();
  transport.stop();
  transport.position = "0:0:0";
  transport.bpm.value = tempo;

  const masterGain = new Tone.Gain(startMuted ? 0 : volume / 100).toDestination();
  const limiter = new Tone.Limiter(-1).connect(masterGain);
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
  let muted = startMuted;
  let currentVolume = volume;
  let playbackMode = startingMode;
  let pendingLandings: string[] = [];
  const releaseVoices = () => {
    bellSynth.releaseAll();
    reedSynth.releaseAll();
    mushroomSynth.releaseAll();
    grassSynth.releaseAll();
    activeVoiceEnds = [];
  };
  const eventId = transport.scheduleRepeat((time) => {
    const safeStep = step;
    const plants = readPlants();
    if (playbackMode === "fireflies") {
      const currentPlantIds = new Set(plants.map((plant) => plant.id));
      pendingLandings = pendingLandings.filter((id) => currentPlantIds.has(id));
    }
    const candidates = playbackMode === "loop"
      ? plantsForStep(plants, safeStep, MAX_PLANTS, loopCount)
      : plantsForLandings(plants, pendingLandings, MAX_PLANTS);
    let playing: readonly GardenPlant[] = [];

    if (muted || currentVolume === 0) {
      activeVoiceEnds = [];
      pendingLandings = [];
    } else {
      const budget = voiceBudget(activeVoiceEnds, time, MAX_SIMULTANEOUS_VOICES);
      activeVoiceEnds = budget.activeUntil;
      playing = candidates.slice(0, budget.available);
      if (playbackMode === "fireflies" && playing.length > 0) {
        const playedIds = new Set(playing.map((plant) => plant.id));
        pendingLandings = pendingLandings.filter((id) => !playedIds.has(id));
      }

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
    }

    Tone.getDraw().schedule(() => {
      const heard = muted || currentVolume === 0 ? [] : playing;
      onDraw({
        step: safeStep,
        plantIds: heard.map((plant) => plant.id),
        species: [...new Set(heard.map((plant) => plant.species))],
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
    setMuted: (nextMuted) => {
      if (muted === nextMuted) return;
      muted = nextMuted;
      if (muted) releaseVoices();
      masterGain.gain.rampTo(muted ? 0 : currentVolume / 100, 0.025);
    },
    setTempo: (nextTempo) => {
      transport.bpm.value = Math.max(MIN_TEMPO, Math.min(MAX_TEMPO, nextTempo));
    },
    setVolume: (nextVolume) => {
      currentVolume = Math.max(0, Math.min(100, nextVolume));
      if (currentVolume === 0) releaseVoices();
      if (!muted) masterGain.gain.rampTo(currentVolume / 100, 0.05);
    },
    setPlaybackMode: (nextMode) => {
      if (playbackMode === nextMode) return;
      playbackMode = nextMode;
      pendingLandings = [];
      releaseVoices();
    },
    queueLanding: (plantId) => {
      if (playbackMode !== "fireflies" || pendingLandings.includes(plantId)) return;
      if (pendingLandings.length < MAX_PLANTS) pendingLandings.push(plantId);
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
      masterGain.dispose();
      activeVoiceEnds = [];
    },
  };
}
