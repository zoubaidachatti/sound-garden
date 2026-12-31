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
  history: GardenPlant[][];
  canUndo: boolean;
  selectedSpecies: PlantSpecies;
  selectSpecies: (species: PlantSpecies) => void;
  plantAt: (x: number, z: number, id?: string) => GardenPlant | null;
  addBellFlower: (x: number, z: number, id?: string) => GardenPlant | null;
  addReed: (x: number, z: number, id?: string) => GardenPlant | null;
  removePlant: (id: string) => GardenPlant | null;
  undo: () => void;
  clear: () => void;
  loadPlants: (plants: GardenPlant[]) => void;
};

export const useGardenStore = create<GardenState>((set, get) => {
  const withHistory = (state: GardenState, plants: GardenPlant[]) => {
    const history = [...state.history, state.plants];
    return {
      plants,
      history,
      canUndo: history.length > 0,
    };
  };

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
      return withHistory(state, [...state.plants, plant]);
    });

    return get().plants.some((current) => current.id === plant.id) ? plant : null;
  };

  return {
    plants: [],
    history: [],
    canUndo: false,
    selectedSpecies: "bell",
    selectSpecies: (species) => set({ selectedSpecies: species }),
    plantAt: (x, z, id) => addPlant(get().selectedSpecies, x, z, id),
    addBellFlower: (x, z, id) => addPlant("bell", x, z, id),
    addReed: (x, z, id) => addPlant("reed", x, z, id),
    removePlant: (id) => {
      let removed: GardenPlant | null = null;
      set((state) => {
        removed = state.plants.find((plant) => plant.id === id) ?? null;
        if (!removed) return state;
        return withHistory(state, state.plants.filter((plant) => plant.id !== id));
      });
      return removed;
    },
    undo: () => set((state) => {
      if (!state.canUndo) return state;
      const plants = state.history.at(-1);
      if (!plants) return state;
      const history = state.history.slice(0, -1);
      return { plants, history, canUndo: history.length > 0 };
    }),
    clear: () => set((state) => {
      if (state.plants.length === 0) return state;
      return withHistory(state, []);
    }),
    loadPlants: (plants) => set({
      plants,
      history: [],
      canUndo: false,
    }),
  };
});
