"use client";

import { create } from "zustand";
import { ISLAND_RADIUS, MAX_PLANTS, positionToMusic } from "./garden-music";

export type BellFlower = {
  id: string;
  x: number;
  z: number;
  midi: number;
  step: number;
};

type GardenState = {
  plants: BellFlower[];
  addBellFlower: (x: number, z: number, id?: string) => BellFlower | null;
  clear: () => void;
};

export const useGardenStore = create<GardenState>((set, get) => ({
  plants: [],
  addBellFlower: (x, z, explicitId) => {
    if (get().plants.length >= MAX_PLANTS) return null;

    const boundedX = Math.max(-ISLAND_RADIUS, Math.min(ISLAND_RADIUS, x));
    const boundedZ = Math.max(-ISLAND_RADIUS, Math.min(ISLAND_RADIUS, z));
    const music = positionToMusic({ x: boundedX, z: boundedZ });
    const flower: BellFlower = {
      id: explicitId ?? globalThis.crypto.randomUUID(),
      x: boundedX,
      z: boundedZ,
      ...music,
    };

    set((state) => {
      if (state.plants.length >= MAX_PLANTS) return state;
      return { plants: [...state.plants, flower] };
    });

    return get().plants.some((plant) => plant.id === flower.id) ? flower : null;
  },
  clear: () => set({ plants: [] }),
}));
