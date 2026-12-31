import type { Garden } from "@/lib/api/generated/models";

export interface GardenStorage {
  save(garden: Garden): Promise<void>;
  find(id: string): Promise<Garden | null>;
}

declare global {
  // Keep the in-memory adapter stable across development hot reloads.
  var soundGardenMemoryStore: Map<string, Garden> | undefined;
}

const gardens = globalThis.soundGardenMemoryStore ??= new Map<string, Garden>();

export class InMemoryGardenStorage implements GardenStorage {
  async save(garden: Garden) {
    gardens.set(garden.id, structuredClone(garden));
  }

  async find(id: string) {
    const garden = gardens.get(id);
    return garden ? structuredClone(garden) : null;
  }
}

export const gardenStorage: GardenStorage = new InMemoryGardenStorage();
