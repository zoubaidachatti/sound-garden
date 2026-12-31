import { GardenExperience } from "@/components/garden/garden-experience";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ garden?: string | string[] }>;
}) {
  const { garden } = await searchParams;
  const sharedGardenId = typeof garden === "string" ? garden : null;

  return <GardenExperience sharedGardenId={sharedGardenId} />;
}
