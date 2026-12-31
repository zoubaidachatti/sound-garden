import { describe, expect, it } from "vitest";
import {
  CreateGardenSchema,
  GardenSnapshotSchema,
} from "./schema";
import {
  MAX_GARDEN_REQUEST_BYTES,
  readJsonBodyWithinLimit,
  RequestBodyTooLargeError,
} from "./request-body";
import { checkGardenSaveRateLimit } from "./rate-limit";
import { InMemoryGardenStorage } from "./storage";

const validInput = {
  plants: [{ species: "bell", x: 1.25, z: -2 }],
  tempo: 84,
};

describe("garden API validation", () => {
  it("accepts valid species, positions and tempo", () => {
    expect(CreateGardenSchema.parse(validInput)).toEqual(validInput);
  });

  it("enforces plant count, allowed species, island positions and integer tempo", () => {
    expect(CreateGardenSchema.safeParse({
      ...validInput,
      plants: Array.from({ length: 13 }, () => validInput.plants[0]),
    }).success).toBe(false);
    expect(CreateGardenSchema.safeParse({
      ...validInput,
      plants: [{ species: "rose", x: 0, z: 0 }],
    }).success).toBe(false);
    expect(CreateGardenSchema.safeParse({
      ...validInput,
      plants: [{ species: "reed", x: 4.01, z: 0 }],
    }).success).toBe(false);
    expect(CreateGardenSchema.safeParse({
      ...validInput,
      plants: [{ species: "grass", x: 0, z: -4.01 }],
    }).success).toBe(false);
    expect(CreateGardenSchema.safeParse({ ...validInput, tempo: 59 }).success).toBe(false);
    expect(CreateGardenSchema.safeParse({ ...validInput, tempo: 120.5 }).success).toBe(false);
  });

  it("validates the saved garden shape", () => {
    expect(GardenSnapshotSchema.safeParse({
      id: "garden-id",
      createdAt: new Date().toISOString(),
      ...validInput,
      plants: [{
        id: "plant-id",
        species: "bell",
        x: 1.25,
        z: -2,
        midi: 69,
        step: 20,
      }],
    }).success).toBe(true);
  });
});

describe("garden API safeguards", () => {
  it("rejects request bodies beyond the 12 KiB cap while streaming", async () => {
    const request = new Request("https://garden.test/gardens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload: "x".repeat(MAX_GARDEN_REQUEST_BYTES) }),
    });

    await expect(readJsonBodyWithinLimit(request)).rejects.toBeInstanceOf(
      RequestBodyTooLargeError,
    );
  });

  it("limits saves to ten per minute and resets the client window", () => {
    const now = 1_000_000;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(checkGardenSaveRateLimit("rate-limit-test", now).allowed).toBe(true);
    }

    const limited = checkGardenSaveRateLimit("rate-limit-test", now);
    expect(limited.allowed).toBe(false);
    expect(limited.retryAfterSeconds).toBe(60);
    expect(checkGardenSaveRateLimit("rate-limit-test", now + 60_000).allowed).toBe(true);
  });

  it("stores immutable snapshots behind the storage interface", async () => {
    const storage = new InMemoryGardenStorage();
    const snapshot = {
      id: "stored-garden",
      createdAt: new Date().toISOString(),
      ...validInput,
      plants: [{
        id: "stored-plant",
        species: "bell" as const,
        x: 0,
        z: 0,
        midi: 60,
        step: 0,
      }],
    };
    await storage.save(snapshot);

    snapshot.plants[0].x = 3;
    const loaded = await storage.find("stored-garden");
    expect(loaded?.plants[0].x).toBe(0);
    expect(await storage.find("missing")).toBeNull();
  });
});
