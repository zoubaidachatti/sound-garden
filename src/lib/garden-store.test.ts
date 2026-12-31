import { beforeEach, describe, expect, it } from "vitest";
import { MAX_PLANTS } from "./garden-music";
import { useGardenStore } from "./garden-store";

describe("garden store", () => {
  beforeEach(() => {
    useGardenStore.setState({
      plants: [],
      history: [],
      canUndo: false,
      selectedSpecies: "bell",
    });
  });

  it("adds a flower with its pitch and loop step from its position", () => {
    const flower = useGardenStore.getState().addBellFlower(0, 2, "flower-test");

    expect(flower).toMatchObject({ id: "flower-test", species: "bell", midi: 72, step: 8 });
    expect(useGardenStore.getState().plants).toEqual([flower]);
  });

  it("plants the currently selected species", () => {
    useGardenStore.getState().selectSpecies("reed");
    const reed = useGardenStore.getState().plantAt(2, 0, "reed-test");

    expect(reed).toMatchObject({ id: "reed-test", species: "reed", midi: 72, step: 0 });
    expect(useGardenStore.getState().plants).toEqual([reed]);
  });

  it("can plant both new seed types from the selected species", () => {
    const store = useGardenStore.getState();
    store.selectSpecies("mushroom");
    const mushroom = store.plantAt(-2, 0, "mushroom-test");
    store.selectSpecies("grass");
    const grass = store.plantAt(0, -2, "grass-test");

    expect(mushroom).toMatchObject({ species: "mushroom", midi: 72, step: 16 });
    expect(grass).toMatchObject({ species: "grass", midi: 72, step: 24 });
    expect(useGardenStore.getState().plants).toEqual([mushroom, grass]);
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

  it("undoes removals and restores a cleared garden", () => {
    const store = useGardenStore.getState();
    const flower = store.addBellFlower(1, 0, "flower-test");
    expect(store.removePlant("flower-test")).toEqual(flower);
    expect(useGardenStore.getState().plants).toEqual([]);
    useGardenStore.getState().undo();
    expect(useGardenStore.getState().plants).toEqual([flower]);

    useGardenStore.getState().clear();
    expect(useGardenStore.getState().plants).toEqual([]);
    useGardenStore.getState().undo();
    expect(useGardenStore.getState().plants).toEqual([flower]);
    useGardenStore.getState().undo();
    expect(useGardenStore.getState().plants).toEqual([]);
    expect(useGardenStore.getState().canUndo).toBe(false);
  });
});
