import { beforeEach, describe, expect, it } from "vitest";
import { MAX_PLANTS } from "./garden-music";
import { useGardenStore } from "./garden-store";

describe("garden store", () => {
  beforeEach(() => {
    useGardenStore.getState().clear();
  });

  it("adds a flower with its pitch and loop step from its position", () => {
    const flower = useGardenStore.getState().addBellFlower(0, 2, "flower-test");

    expect(flower).toMatchObject({ id: "flower-test", midi: 72, step: 8 });
    expect(useGardenStore.getState().plants).toEqual([flower]);
  });

  it("keeps the island bounded and limits the total plant count", () => {
    const outside = useGardenStore.getState().addBellFlower(10, 0, "edge");
    expect(outside?.x).toBe(4);

    useGardenStore.getState().clear();
    for (let index = 0; index < MAX_PLANTS; index += 1) {
      expect(useGardenStore.getState().addBellFlower(1, 0, `flower-${index}`)).not.toBeNull();
    }

    expect(useGardenStore.getState().addBellFlower(1, 0, "too-many")).toBeNull();
    expect(useGardenStore.getState().plants).toHaveLength(MAX_PLANTS);
  });

  it("clears the garden", () => {
    useGardenStore.getState().addBellFlower(1, 0, "flower-test");
    useGardenStore.getState().clear();

    expect(useGardenStore.getState().plants).toEqual([]);
  });
});
