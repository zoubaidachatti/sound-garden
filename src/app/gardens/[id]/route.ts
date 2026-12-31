import { GardenIdSchema, GardenSnapshotSchema } from "@/lib/gardens/schema";
import { gardenStorage } from "@/lib/gardens/storage";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const parsedId = GardenIdSchema.safeParse(id);
  if (!parsedId.success) {
    return Response.json({ error: "Garden not found." }, { status: 404 });
  }

  const garden = await gardenStorage.find(parsedId.data);
  if (!garden) {
    return Response.json({ error: "Garden not found." }, { status: 404 });
  }

  return Response.json(GardenSnapshotSchema.parse(garden));
}
