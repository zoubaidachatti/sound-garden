import { z } from "zod";
import {
  ISLAND_RADIUS,
  MAX_PLANTS,
  MAX_TEMPO,
  MIN_TEMPO,
  PLANT_SPECIES,
} from "../garden-music";

export const GardenPlantInputSchema = z.strictObject({
  species: z.enum(PLANT_SPECIES),
  x: z.number().finite().min(-ISLAND_RADIUS).max(ISLAND_RADIUS),
  z: z.number().finite().min(-ISLAND_RADIUS).max(ISLAND_RADIUS),
});

export const CreateGardenSchema = z.strictObject({
  plants: z.array(GardenPlantInputSchema).max(MAX_PLANTS),
  tempo: z.number().int().min(MIN_TEMPO).max(MAX_TEMPO),
});

export const GardenPlantSchema = GardenPlantInputSchema.extend({
  id: z.string().min(1).max(64),
  midi: z.number().int().min(60).max(84),
  step: z.number().int().min(0).max(31),
});

export const GardenSnapshotSchema = z.strictObject({
  id: z.string().min(1).max(64),
  createdAt: z.string().datetime(),
  plants: z.array(GardenPlantSchema).max(MAX_PLANTS),
  tempo: z.number().int().min(MIN_TEMPO).max(MAX_TEMPO),
});

export const GardenIdSchema = z.string().min(1).max(64);

export type CreateGardenInput = z.infer<typeof CreateGardenSchema>;
