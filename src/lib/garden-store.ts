"use client";

import { create } from "zustand";
import {
  ISLAND_RADIUS,
  MAX_PLANTS,
  positionToMusic,
  type PlantSpecies,
} from "./garden-music";

export type GardenPlant = {
  id: string;
  species: PlantSpecies;
  x: number;
  z: number;
  midi: number;
  step: number;
};

export type BellFlower = GardenPlant & { species: "bell" };

type GardenState = {
  plants: GardenPlant[];
  selectedSpecies: PlantSpecies;
  selectSpecies: (species: PlantSpecies) => void;
  plantAt: (x: number, z: number, id?: string) => GardenPlant | null;
  addBellFlower: (x: number, z: number, id?: string) => GardenPlant | null;
  addReed: (x: number, z: number, id?: string) => GardenPlant | null;
  clear: () => void;
};

export const useGardenStore = create<GardenState>((set, get) => {
  const addPlant = (
    species: PlantSpecies,
    x: number,
    z: number,
    explicitId?: string,
  ): GardenPlant | null => {
    if (get().plants.length >= MAX_PLANTS) return null;

    const boundedX = Math.max(-ISLAND_RADIUS, Math.min(ISLAND_RADIUS, x));
    const boundedZ = Math.max(-ISLAND_RADIUS, Math.min(ISLAND_RADIUS, z));
    const music = positionToMusic({ x: boundedX, z: boundedZ });
    const plant: GardenPlant = {
      id: explicitId ?? globalThis.crypto.randomUUID(),
      species,
      x: boundedX,
      z: boundedZ,
      ...music,
    };

    set((state) => {
      if (state.plants.length >= MAX_PLANTS) return state;
      return { plants: [...state.plants, plant] };
    });

    return get().plants.some((current) => current.id === plant.id) ? plant : null;
  };

  return {
    plants: [],
    selectedSpecies: "bell",
    selectSpecies: (species) => set({ selectedSpecies: species }),
    plantAt: (x, z, id) => addPlant(get().selectedSpecies, x, z, id),
    addBellFlower: (x, z, id) => addPlant("bell", x, z, id),
    addReed: (x, z, id) => addPlant("reed", x, z, id),
    clear: () => set({ plants: [] }),
  };
});
