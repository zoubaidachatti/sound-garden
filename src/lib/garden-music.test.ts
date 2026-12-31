import { describe, expect, it } from "vitest";
import {
  LOOP_STEPS,
  PENTATONIC_MIDI,
  loopTurnForStep,
  midiToFrequency,
  nextLoopStep,
  plantsForLandings,
  plantsForStep,
  positionToMusic,
  stepProgress,
  stepToTransportPosition,
  voiceBudget,
} from "./garden-music";

describe("positionToMusic", () => {
  it("maps distance from center to notes in the pentatonic scale", () => {
    const center = positionToMusic({ x: 0, z: 0 });
    const halfway = positionToMusic({ x: 2, z: 0 });
    const edge = positionToMusic({ x: 4, z: 0 });

    expect(center.midi).toBe(PENTATONIC_MIDI[0]);
    expect(halfway.midi).toBe(PENTATONIC_MIDI[5]);
    expect(edge.midi).toBe(PENTATONIC_MIDI.at(-1));
    expect(PENTATONIC_MIDI).toContain(halfway.midi);
  });

  it("maps the angle around the center to all 32 loop steps", () => {
    expect(positionToMusic({ x: 2, z: 0 }).step).toBe(0);
    expect(positionToMusic({ x: 0, z: 2 }).step).toBe(8);
    expect(positionToMusic({ x: -2, z: 0 }).step).toBe(16);
    expect(positionToMusic({ x: 0, z: -2 }).step).toBe(24);
  });

  it("clamps positions outside the island to the highest scale note", () => {
    expect(positionToMusic({ x: 8, z: 0 }).midi).toBe(PENTATONIC_MIDI.at(-1));
  });
});

describe("loop timing", () => {
  it("converts steps to Tone transport positions and wraps at eight bars", () => {
    expect(stepToTransportPosition(0)).toBe("0:0:0");
    expect(stepToTransportPosition(7)).toBe("1:3:0");
    expect(stepToTransportPosition(31)).toBe("7:3:0");
    expect(stepToTransportPosition(LOOP_STEPS)).toBe("0:0:0");
    expect(nextLoopStep(31)).toBe(0);
  });

  it("interpolates a visual playhead using the beat duration", () => {
    expect(stepProgress(1, 0, 60)).toBe(1);
    expect(stepProgress(0.5, 0, 120)).toBe(1);
    expect(stepProgress(0.125, 0, 120)).toBe(0.25);
    expect(loopTurnForStep(7, 0.5)).toBe(7.5 / LOOP_STEPS);
    expect(loopTurnForStep(31, 1)).toBe(1);
  });

  it("converts MIDI notes to audible frequencies in hertz", () => {
    expect(midiToFrequency(60)).toBeCloseTo(261.63, 1);
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(84)).toBeCloseTo(1046.5, 0);
  });

  it("keeps overlapping release tails under the global voice cap", () => {
    expect(voiceBudget([2, 3], 1, 4)).toEqual({
      activeUntil: [2, 3],
      available: 2,
    });
    expect(voiceBudget([0.5, 2, 3, 4, 5], 1, 4)).toEqual({
      activeUntil: [2, 3, 4, 5],
      available: 0,
    });
  });

  it("limits simultaneous plants to the voice budget", () => {
    const plants = Array.from({ length: 6 }, (_, index) => ({
      id: `flower-${index}`,
      x: 1,
      z: 0,
      midi: 60 as const,
      step: 4,
      species: "bell" as const,
    }));

    expect(plantsForStep(plants, 4)).toHaveLength(4);
    expect(plantsForStep(plants, 5)).toHaveLength(0);
  });

  it("rotates crowded steps so plants beyond the cap get a turn", () => {
    const plants = Array.from({ length: 6 }, (_, index) => ({
      id: `plant-${index}`,
      x: 1,
      z: 0,
      midi: 60,
      step: 4,
      species: "bell" as const,
    }));

    expect(plantsForStep(plants, 4, 4, 0).map(({ id }) => id)).toEqual([
      "plant-0", "plant-1", "plant-2", "plant-3",
    ]);
    expect(plantsForStep(plants, 4, 4, 4).map(({ id }) => id)).toEqual([
      "plant-4", "plant-5", "plant-0", "plant-1",
    ]);
  });

  it("resolves firefly landings in order and ignores duplicate or stale IDs", () => {
    const plants = [
      { id: "bell", species: "bell" as const, x: 0, z: 0, midi: 60, step: 0 },
      { id: "reed", species: "reed" as const, x: 1, z: 0, midi: 62, step: 1 },
      { id: "mushroom", species: "mushroom" as const, x: 0, z: 1, midi: 64, step: 2 },
    ];

    expect(plantsForLandings(
      plants,
      ["reed", "reed", "missing", "bell", "mushroom"],
      2,
    ).map((plant) => plant.id)).toEqual(["reed", "bell"]);
  });
});
