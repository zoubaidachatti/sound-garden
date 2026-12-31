import { randomUUID } from "node:crypto";
import type { Garden } from "@/lib/api/generated/models";
import { positionToMusic } from "@/lib/garden-music";
import {
  CreateGardenSchema,
  GardenSnapshotSchema,
} from "@/lib/gardens/schema";
import {
  getGardenSaveClientKey,
  checkGardenSaveRateLimit,
} from "@/lib/gardens/rate-limit";
import {
  MAX_GARDEN_REQUEST_BYTES,
  readJsonBodyWithinLimit,
  RequestBodyTooLargeError,
} from "@/lib/gardens/request-body";
import { gardenStorage } from "@/lib/gardens/storage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const rateLimit = checkGardenSaveRateLimit(getGardenSaveClientKey(request));
  if (!rateLimit.allowed) {
    return Response.json(
      { error: "Too many gardens saved. Please try again shortly." },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      },
    );
  }

  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Expected an application/json body." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await readJsonBodyWithinLimit(request);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return Response.json(
        { error: `Garden requests may not exceed ${MAX_GARDEN_REQUEST_BYTES} bytes.` },
        { status: 413 },
      );
    }
    return Response.json({ error: "Request body must contain valid JSON." }, { status: 400 });
  }

  const parsed = CreateGardenSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Garden data is invalid.", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const garden: Garden = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    tempo: parsed.data.tempo,
    plants: parsed.data.plants.map((plant) => ({
      ...plant,
      id: randomUUID(),
      ...positionToMusic(plant),
    })),
  };
  const snapshot = GardenSnapshotSchema.parse(garden);
  await gardenStorage.save(snapshot);

  return Response.json(snapshot, { status: 201 });
}
