"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Color as ThreeColor, Matrix4, Object3D } from "three";
import type { Color, InstancedMesh } from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { useGardenStore } from "@/lib/garden-store";
import type { GardenPlant } from "@/lib/garden-store";
import {
  MAX_PLANTS,
  MAX_VOICES_PER_STEP,
  loopTurnForStep,
  stepProgress,
} from "@/lib/garden-music";
import { Bloom, EffectComposer } from "@react-three/postprocessing";

export type GardenVisualRuntime = {
  step: number;
  activePlantIds: Set<string>;
};

type GardenSceneProps = {
  runtime: GardenVisualRuntime;
  onPlant: (plant: GardenPlant) => void;
  onGardenFull: () => void;
  onRemove: (id: string) => void;
  reducedMotion: boolean;
  isNight: boolean;
  tempo: number;
  removeMode: boolean;
  isInteractionDisabled: boolean;
};

const COARSE_POINTER_QUERY = "(pointer: coarse)";

function subscribeToCoarsePointer(onChange: () => void) {
  const preference = window.matchMedia(COARSE_POINTER_QUERY);
  preference.addEventListener("change", onChange);
  return () => preference.removeEventListener("change", onChange);
}

function getCoarsePointerPreference() {
  return window.matchMedia(COARSE_POINTER_QUERY).matches;
}

function getServerCoarsePointerPreference() {
  return false;
}

export function GardenScene({
  runtime,
  onPlant,
  onGardenFull,
  onRemove,
  reducedMotion,
  isNight,
  tempo,
  removeMode,
  isInteractionDisabled,
}: GardenSceneProps) {
  const plants = useGardenStore((state) => state.plants);
  const plantAt = useGardenStore((state) => state.plantAt);
  const coarsePointer = useSyncExternalStore(
    subscribeToCoarsePointer,
    getCoarsePointerPreference,
    getServerCoarsePointerPreference,
  );

  const handleGroundTap = useCallback((event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (isInteractionDisabled) return;
    const { x, z } = event.point;
    if (removeMode) {
      let nearestPlant: GardenPlant | null = null;
      let nearestDistance = Infinity;
      for (const plant of plants) {
        const distance = Math.hypot(plant.x - x, plant.z - z);
        if (distance < nearestDistance) {
          nearestPlant = plant;
          nearestDistance = distance;
        }
      }
      if (nearestPlant && nearestDistance <= 0.9) onRemove(nearestPlant.id);
      return;
    }

    const plant = plantAt(x, z);
    if (plant) onPlant(plant);
    else onGardenFull();
  }, [isInteractionDisabled, onGardenFull, onPlant, onRemove, plantAt, plants, removeMode]);

  return (
    <div className="garden-canvas absolute inset-0" data-testid="garden-canvas">
      <Canvas
        dpr={coarsePointer ? 0.75 : [1, 1.45]}
        camera={{ position: [0, 7.7, 9.4], fov: 40 }}
        gl={{ alpha: true, antialias: false, powerPreference: "low-power" }}
        onCreated={({ gl }) => {
          gl.setClearColor("#000000", 0);
        }}
      >
        <SceneContents
          plants={plants}
          runtime={runtime}
          onGroundTap={handleGroundTap}
          reducedMotion={reducedMotion}
          isNight={isNight}
          tempo={tempo}
        />
      </Canvas>
    </div>
  );
}

type SceneContentsProps = {
  plants: GardenPlant[];
  runtime: GardenVisualRuntime;
  onGroundTap: (event: ThreeEvent<MouseEvent>) => void;
  reducedMotion: boolean;
  isNight: boolean;
  tempo: number;
};

const PARTICLES_PER_NOTE = 6;
const PARTICLE_CAPACITY = MAX_VOICES_PER_STEP * PARTICLES_PER_NOTE;
const REED_STALKS = [
  { x: -0.26, z: 0.02, height: 1.58, lean: -0.18 },
  { x: 0, z: -0.04, height: 2.08, lean: 0.02 },
  { x: 0.25, z: 0.04, height: 1.72, lean: 0.2 },
] as const;
const MUSHROOM_SPOTS = [
  { x: -0.18, y: 1.005, z: -0.1 },
  { x: 0.16, y: 1.025, z: -0.12 },
  { x: -0.06, y: 1.055, z: 0.08 },
  { x: 0.22, y: 0.97, z: 0.1 },
  { x: -0.23, y: 0.96, z: 0.1 },
] as const;
const GRASS_BLADES = Array.from({ length: 7 }, (_, index) => {
  const angle = (index / 7) * Math.PI * 2;
  return {
    x: Math.cos(angle) * (0.08 + (index % 2) * 0.045),
    z: Math.sin(angle) * (0.08 + (index % 2) * 0.045),
    height: 0.63 + (index % 4) * 0.1,
    lean: Math.cos(angle) * (0.18 + (index % 3) * 0.045),
    leanX: Math.sin(angle) * 0.12,
  };
});

function SceneContents({
  plants,
  runtime,
  onGroundTap,
  reducedMotion,
  isNight,
  tempo,
}: SceneContentsProps) {
  const playhead = useRef<Object3D>(null);
  const previousStep = useRef(-1);
  const stepStartedAt = useRef(0);
  const previousTempo = useRef(tempo);
  const sceneWidth = useThree((state) => state.size.width);
  const bellFlowers = useMemo(
    () => plants.filter((plant) => plant.species === "bell"),
    [plants],
  );
  const reeds = useMemo(
    () => plants.filter((plant) => plant.species === "reed"),
    [plants],
  );
  const mushrooms = useMemo(
    () => plants.filter((plant) => plant.species === "mushroom"),
    [plants],
  );
  const grass = useMemo(
    () => plants.filter((plant) => plant.species === "grass"),
    [plants],
  );

  useFrame((state) => {
    const ring = playhead.current;
    if (!ring || runtime.step < 0) return;
    if (runtime.step !== previousStep.current) {
      previousStep.current = runtime.step;
      stepStartedAt.current = state.clock.elapsedTime;
      previousTempo.current = tempo;
    } else if (tempo !== previousTempo.current) {
      const progress = stepProgress(
        state.clock.elapsedTime,
        stepStartedAt.current,
        previousTempo.current,
      );
      stepStartedAt.current = state.clock.elapsedTime - progress * (60 / tempo);
      previousTempo.current = tempo;
    }
    if (reducedMotion) return;

    const progress = stepProgress(state.clock.elapsedTime, stepStartedAt.current, tempo);
    const turns = loopTurnForStep(runtime.step, progress);
    ring.rotation.y = -turns * Math.PI * 2;
    ring.position.y = 0.22 + Math.sin(state.clock.elapsedTime * 1.8) * 0.018;
  });

  return (
    <>
      <ambientLight
        intensity={isNight ? 0.85 : 1.15}
        color={isNight ? "#c4ccdc" : "#f4e3bf"}
      />
      <hemisphereLight
        args={[isNight ? "#98a8c8" : "#ffe2bb", "#394a4a", isNight ? 0.55 : 0.85]}
      />
      <directionalLight
        position={[-4, 8, 3]}
        intensity={isNight ? 1.65 : 2.45}
        color={isNight ? "#f5d8c0" : "#fff0d6"}
      />
      <pointLight
        position={[3, 3, -3]}
        intensity={isNight ? 14 : 7}
        distance={12}
        color={isNight ? "#b7c8df" : "#e2bfa0"}
      />
      <mesh position={[0, -0.22, 0]} receiveShadow>
        <cylinderGeometry args={[4.02, 3.55, 0.68, 64]} />
        <meshStandardMaterial color="#465d56" roughness={0.92} />
      </mesh>
      <mesh
        position={[0, 0.125, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={onGroundTap}
        receiveShadow
      >
        <circleGeometry args={[4, 64]} />
        <meshStandardMaterial color="#79976d" roughness={1} />
      </mesh>
      <mesh
        position={[0, 0.205, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <torusGeometry args={[3.72, 0.018, 6, 112]} />
        <meshBasicMaterial color="#d8f6c1" transparent opacity={0.62} />
      </mesh>
      <group ref={playhead} position={[0, 0.22, 0]}>
        <mesh position={[3.72, 0, 0]}>
          <sphereGeometry args={[0.075, 12, 8]} />
          <meshBasicMaterial color="#f0ffd7" />
        </mesh>
      </group>

      <IslandDetails />
      <BellFlowerGardenVisuals
        plants={bellFlowers}
        runtime={runtime}
        reducedMotion={reducedMotion}
      />
      <ReedGardenVisuals
        plants={reeds}
        runtime={runtime}
        reducedMotion={reducedMotion}
      />
      <MushroomGardenVisuals
        plants={mushrooms}
        runtime={runtime}
        reducedMotion={reducedMotion}
      />
      <GrassGardenVisuals
        plants={grass}
        runtime={runtime}
        reducedMotion={reducedMotion}
      />
      <PlaybackParticles
        plants={plants}
        runtime={runtime}
        reducedMotion={reducedMotion}
      />
      {sceneWidth >= 640 && (
        <EffectComposer multisampling={0} resolutionScale={0.55}>
          <Bloom
            intensity={0.38}
            luminanceThreshold={0.84}
            luminanceSmoothing={0.18}
            levels={2}
          />
        </EffectComposer>
      )}
    </>
  );
}

function IslandDetails() {
  const stonesMesh = useRef<InstancedMesh>(null);
  const dummy = useMemo(() => new Object3D(), []);
  const stones = useMemo(() => {
    return Array.from({ length: 18 }, (_, index) => {
      const angle = (index / 18) * Math.PI * 2;
      const radius = 3.72 + (index % 2) * 0.08;
      return {
        key: `stone-${index}`,
        position: [Math.cos(angle) * radius, 0.04, Math.sin(angle) * radius] as [
          number,
          number,
          number,
        ],
        scale: 0.12 + (index % 3) * 0.025,
      };
    });
  }, []);

  useLayoutEffect(() => {
    const mesh = stonesMesh.current;
    if (!mesh) return;

    stones.forEach((stone, index) => {
      dummy.position.set(...stone.position);
      dummy.scale.setScalar(stone.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [dummy, stones]);

  return (
    <group>
      <instancedMesh ref={stonesMesh} args={[undefined, undefined, stones.length]}>
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#cfb88f" roughness={0.9} />
      </instancedMesh>
      <mesh position={[0, -0.36, 0]}>
        <cylinderGeometry args={[3.65, 3.15, 0.14, 64]} />
        <meshStandardMaterial color="#2f443f" roughness={1} />
      </mesh>
    </group>
  );
}

type PlantMotion = { bornAt: number; wasActive: boolean; pulseAt: number };

function BellFlowerGardenVisuals({
  plants,
  runtime,
  reducedMotion,
}: {
  plants: readonly GardenPlant[];
  runtime: GardenVisualRuntime;
  reducedMotion: boolean;
}) {
  const stems = useRef<InstancedMesh>(null);
  const leaves = useRef<InstancedMesh>(null);
  const bells = useRef<InstancedMesh>(null);
  const rims = useRef<InstancedMesh>(null);
  const centers = useRef<InstancedMesh>(null);
  const root = useRef(new Object3D());
  const part = useRef(new Object3D());
  const head = useRef(new Object3D());
  const combinedMatrix = useRef(new Matrix4());
  const headMatrix = useRef(new Matrix4());
  const motionById = useRef(new Map<string, PlantMotion>());

  useFrame((state) => {
    const stemMesh = stems.current;
    const leafMesh = leaves.current;
    const bellMesh = bells.current;
    const rimMesh = rims.current;
    const centerMesh = centers.current;
    if (!stemMesh || !leafMesh || !bellMesh || !rimMesh || !centerMesh) return;

    const elapsed = state.clock.elapsedTime;
    const rootObject = root.current;
    const partObject = part.current;
    const headObject = head.current;
    const matrix = combinedMatrix.current;
    const headWorldMatrix = headMatrix.current;
    stemMesh.count = plants.length;
    leafMesh.count = plants.length * 2;
    bellMesh.count = plants.length;
    rimMesh.count = plants.length;
    centerMesh.count = plants.length;

    plants.forEach((plant, plantIndex) => {
      let plantMotion = motionById.current.get(plant.id);
      if (!plantMotion) {
        plantMotion = { bornAt: elapsed, wasActive: false, pulseAt: elapsed };
        motionById.current.set(plant.id, plantMotion);
      }

      const active = runtime.activePlantIds.has(plant.id);
      if (active && !plantMotion.wasActive) plantMotion.pulseAt = elapsed;
      plantMotion.wasActive = active;
      const growth = reducedMotion
        ? 1
        : Math.min(1, (elapsed - plantMotion.bornAt) / 0.85);
      const pulseAge = elapsed - plantMotion.pulseAt;
      const pulse = active && !reducedMotion
        ? Math.exp(-pulseAge * 8) * Math.sin(pulseAge * 17) * 0.2
        : 0;
      const sway = reducedMotion
        ? 0
        : Math.sin(elapsed * 1.25 + plant.x * 2) * 0.035;

      rootObject.position.set(
        plant.x,
        0.13 + (active && !reducedMotion ? Math.max(0, pulse) * 0.42 : 0),
        plant.z,
      );
      rootObject.rotation.set(0, 0, sway + (active && !reducedMotion ? pulse * 0.45 : 0));
      rootObject.scale.setScalar(growth * (1 + pulse));
      rootObject.updateMatrix();

      partObject.position.set(0, 0.73, 0);
      partObject.rotation.set(0, 0, 0);
      partObject.scale.set(1, 1.35, 1);
      partObject.updateMatrix();
      matrix.multiplyMatrices(rootObject.matrix, partObject.matrix);
      stemMesh.setMatrixAt(plantIndex, matrix);

      for (let leafIndex = 0; leafIndex < 2; leafIndex += 1) {
        const x = leafIndex === 0 ? -0.14 : 0.15;
        const y = leafIndex === 0 ? 0.42 : 0.65;
        partObject.position.set(x, y, 0);
        partObject.rotation.set(leafIndex === 0 ? 0.15 : -0.1, 0, leafIndex === 0 ? 0.65 : -0.62);
        partObject.scale.set(
          leafIndex === 0 ? 0.22 : 0.2,
          leafIndex === 0 ? 0.075 : 0.07,
          leafIndex === 0 ? 0.11 : 0.1,
        );
        partObject.updateMatrix();
        matrix.multiplyMatrices(rootObject.matrix, partObject.matrix);
        leafMesh.setMatrixAt(plantIndex * 2 + leafIndex, matrix);
      }

      headObject.position.set(0, 1.4, 0);
      headObject.rotation.set(
        0,
        0,
        reducedMotion ? 0 : Math.sin(elapsed * 1.7 + plant.z) * 0.05 + pulse * 0.5,
      );
      headObject.scale.setScalar(1);
      headObject.updateMatrix();
      headWorldMatrix.multiplyMatrices(rootObject.matrix, headObject.matrix);

      partObject.position.set(0, 0, 0);
      partObject.rotation.set(0, 0, 0);
      partObject.scale.setScalar(1);
      partObject.updateMatrix();
      matrix.multiplyMatrices(headWorldMatrix, partObject.matrix);
      bellMesh.setMatrixAt(plantIndex, matrix);

      partObject.position.set(0, -0.22, 0);
      partObject.rotation.set(0, 0, 0);
      partObject.scale.setScalar(1);
      partObject.updateMatrix();
      matrix.multiplyMatrices(headWorldMatrix, partObject.matrix);
      rimMesh.setMatrixAt(plantIndex, matrix);

      partObject.position.set(0, -0.31, 0);
      partObject.rotation.set(0, 0, 0);
      partObject.scale.setScalar(1);
      partObject.updateMatrix();
      matrix.multiplyMatrices(headWorldMatrix, partObject.matrix);
      centerMesh.setMatrixAt(plantIndex, matrix);
    });

    stemMesh.instanceMatrix.needsUpdate = true;
    leafMesh.instanceMatrix.needsUpdate = true;
    bellMesh.instanceMatrix.needsUpdate = true;
    rimMesh.instanceMatrix.needsUpdate = true;
    centerMesh.instanceMatrix.needsUpdate = true;
  });

  const caps = MAX_PLANTS;

  return (
    <>
      <instancedMesh
        ref={stems}
        args={[undefined, undefined, caps]}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.035, 0.07, 1, 8]} />
        <meshStandardMaterial color="#568469" roughness={0.86} />
      </instancedMesh>
      <instancedMesh
        ref={leaves}
        args={[undefined, undefined, caps * 2]}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 12, 8]} />
        <meshStandardMaterial color="#79a07a" roughness={0.84} />
      </instancedMesh>
      <instancedMesh
        ref={bells}
        args={[undefined, undefined, caps]}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.34, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.82]} />
        <meshStandardMaterial
          color="#d7b4d7"
          emissive="#8b628d"
          emissiveIntensity={0.34}
          roughness={0.48}
        />
      </instancedMesh>
      <instancedMesh
        ref={rims}
        args={[undefined, undefined, caps]}
        frustumCulled={false}
      >
        <torusGeometry args={[0.265, 0.055, 8, 24]} />
        <meshStandardMaterial color="#eddaea" roughness={0.48} />
      </instancedMesh>
      <instancedMesh
        ref={centers}
        args={[undefined, undefined, caps]}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.07, 12, 8]} />
        <meshStandardMaterial color="#e8d49f" emissive="#b39a69" emissiveIntensity={0.25} />
      </instancedMesh>
    </>
  );
}

function ReedGardenVisuals({
  plants,
  runtime,
  reducedMotion,
}: {
  plants: readonly GardenPlant[];
  runtime: GardenVisualRuntime;
  reducedMotion: boolean;
}) {
  const stems = useRef<InstancedMesh>(null);
  const leaves = useRef<InstancedMesh>(null);
  const plumes = useRef<InstancedMesh>(null);
  const root = useRef(new Object3D());
  const part = useRef(new Object3D());
  const combinedMatrix = useRef(new Matrix4());
  const motionById = useRef(new Map<string, PlantMotion>());
  const capacity = MAX_PLANTS * REED_STALKS.length;

  useFrame((state) => {
    const stemMesh = stems.current;
    const leafMesh = leaves.current;
    const plumeMesh = plumes.current;
    const rootObject = root.current;
    const partObject = part.current;
    const matrix = combinedMatrix.current;
    if (!stemMesh || !leafMesh || !plumeMesh) return;

    const elapsed = state.clock.elapsedTime;
    const activeCount = plants.length * REED_STALKS.length;
    stemMesh.count = activeCount;
    leafMesh.count = activeCount;
    plumeMesh.count = activeCount;

    plants.forEach((plant, plantIndex) => {
      let plantMotion = motionById.current.get(plant.id);
      if (!plantMotion) {
        plantMotion = { bornAt: elapsed, wasActive: false, pulseAt: elapsed };
        motionById.current.set(plant.id, plantMotion);
      }

      const active = runtime.activePlantIds.has(plant.id);
      if (active && !plantMotion.wasActive) plantMotion.pulseAt = elapsed;
      plantMotion.wasActive = active;

      const growth = reducedMotion
        ? 1
        : Math.min(1, (elapsed - plantMotion.bornAt) / 0.9);
      const pulseAge = elapsed - plantMotion.pulseAt;
      const pulse = active && !reducedMotion
        ? Math.exp(-pulseAge * 5.5) * Math.sin(pulseAge * 13) * 0.13
        : 0;
      const sway = reducedMotion
        ? 0
        : Math.sin(elapsed * 0.9 + plant.x * 1.5) * 0.045;

      rootObject.position.set(
        plant.x,
        0.13 + (active && !reducedMotion ? Math.max(0, pulse) * 0.3 : 0),
        plant.z,
      );
      rootObject.rotation.set(0, 0, sway + (active && !reducedMotion ? pulse * 0.35 : 0));
      rootObject.scale.setScalar(growth * (1 + pulse));
      rootObject.updateMatrix();

      REED_STALKS.forEach((stalk, stalkIndex) => {
        const instance = plantIndex * REED_STALKS.length + stalkIndex;

        partObject.position.set(stalk.x, stalk.height / 2, stalk.z);
        partObject.rotation.set(0, 0, stalk.lean);
        partObject.scale.set(1, stalk.height, 1);
        partObject.updateMatrix();
        matrix.multiplyMatrices(rootObject.matrix, partObject.matrix);
        stemMesh.setMatrixAt(instance, matrix);

        partObject.position.set(
          stalk.x + (stalkIndex === 1 ? 0.13 : -0.13),
          stalk.height * 0.43,
          stalk.z + 0.015,
        );
        partObject.rotation.set(0.1, 0, stalkIndex === 1 ? -0.9 : 0.92);
        partObject.scale.set(0.1, stalk.height * 0.24, 0.075);
        partObject.updateMatrix();
        matrix.multiplyMatrices(rootObject.matrix, partObject.matrix);
        leafMesh.setMatrixAt(instance, matrix);

        partObject.position.set(
          stalk.x + Math.sin(stalk.lean) * stalk.height * 0.5,
          stalk.height + 0.02,
          stalk.z,
        );
        partObject.rotation.set(0.08, 0, stalk.lean * 0.35);
        partObject.scale.set(0.09, 0.2, 0.085);
        partObject.updateMatrix();
        matrix.multiplyMatrices(rootObject.matrix, partObject.matrix);
        plumeMesh.setMatrixAt(instance, matrix);
      });
    });

    stemMesh.instanceMatrix.needsUpdate = true;
    leafMesh.instanceMatrix.needsUpdate = true;
    plumeMesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={stems}
        args={[undefined, undefined, capacity]}
        castShadow
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.022, 0.047, 1, 7]} />
        <meshStandardMaterial color="#788f85" roughness={0.88} />
      </instancedMesh>
      <instancedMesh
        ref={leaves}
        args={[undefined, undefined, capacity]}
        castShadow
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial color="#8ca99a" roughness={0.88} />
      </instancedMesh>
      <instancedMesh
        ref={plumes}
        args={[undefined, undefined, capacity]}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial
          color="#dbc9ad"
          emissive="#a58a69"
          emissiveIntensity={0.58}
          roughness={0.86}
        />
      </instancedMesh>
    </>
  );
}

function MushroomGardenVisuals({
  plants,
  runtime,
  reducedMotion,
}: {
  plants: readonly GardenPlant[];
  runtime: GardenVisualRuntime;
  reducedMotion: boolean;
}) {
  const stems = useRef<InstancedMesh>(null);
  const caps = useRef<InstancedMesh>(null);
  const spots = useRef<InstancedMesh>(null);
  const root = useRef(new Object3D());
  const part = useRef(new Object3D());
  const matrix = useRef(new Matrix4());
  const motionById = useRef(new Map<string, PlantMotion>());

  useFrame((state) => {
    const stemMesh = stems.current;
    const capMesh = caps.current;
    const spotMesh = spots.current;
    const rootObject = root.current;
    const partObject = part.current;
    const combinedMatrix = matrix.current;
    if (!stemMesh || !capMesh || !spotMesh) return;

    const elapsed = state.clock.elapsedTime;
    stemMesh.count = plants.length;
    capMesh.count = plants.length;
    spotMesh.count = plants.length * MUSHROOM_SPOTS.length;

    plants.forEach((plant, plantIndex) => {
      let plantMotion = motionById.current.get(plant.id);
      if (!plantMotion) {
        plantMotion = { bornAt: elapsed, wasActive: false, pulseAt: elapsed };
        motionById.current.set(plant.id, plantMotion);
      }

      const active = runtime.activePlantIds.has(plant.id);
      if (active && !plantMotion.wasActive) plantMotion.pulseAt = elapsed;
      plantMotion.wasActive = active;
      const growth = reducedMotion
        ? 1
        : Math.min(1, (elapsed - plantMotion.bornAt) / 0.8);
      const pulseAge = elapsed - plantMotion.pulseAt;
      const pulse = active && !reducedMotion
        ? Math.exp(-pulseAge * 7) * Math.sin(pulseAge * 15) * 0.12
        : 0;
      const sway = reducedMotion ? 0 : Math.sin(elapsed * 0.8 + plant.z) * 0.018;

      rootObject.position.set(
        plant.x,
        0.13 + (active && !reducedMotion ? Math.max(0, pulse) * 0.24 : 0),
        plant.z,
      );
      rootObject.rotation.set(0, 0, sway + (active && !reducedMotion ? pulse * 0.3 : 0));
      rootObject.scale.setScalar(growth * (1 + pulse));
      rootObject.updateMatrix();

      partObject.position.set(0, 0.31, 0);
      partObject.rotation.set(0, 0, 0);
      partObject.scale.set(1, 0.62, 1);
      partObject.updateMatrix();
      combinedMatrix.multiplyMatrices(rootObject.matrix, partObject.matrix);
      stemMesh.setMatrixAt(plantIndex, combinedMatrix);

      partObject.position.set(0, 0.76, 0);
      partObject.rotation.set(0, 0, sway * 0.35);
      partObject.scale.set(0.44, 0.26, 0.41);
      partObject.updateMatrix();
      combinedMatrix.multiplyMatrices(rootObject.matrix, partObject.matrix);
      capMesh.setMatrixAt(plantIndex, combinedMatrix);

      MUSHROOM_SPOTS.forEach((spot, spotIndex) => {
        const instance = plantIndex * MUSHROOM_SPOTS.length + spotIndex;
        partObject.position.set(spot.x, spot.y, spot.z);
        partObject.rotation.set(0, 0, 0);
        partObject.scale.set(0.047, 0.025, 0.044);
        partObject.updateMatrix();
        combinedMatrix.multiplyMatrices(rootObject.matrix, partObject.matrix);
        spotMesh.setMatrixAt(instance, combinedMatrix);
      });
    });

    stemMesh.instanceMatrix.needsUpdate = true;
    capMesh.instanceMatrix.needsUpdate = true;
    spotMesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={stems}
        args={[undefined, undefined, MAX_PLANTS]}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.15, 0.19, 1, 10]} />
        <meshStandardMaterial color="#d7c6ab" roughness={0.92} />
      </instancedMesh>
      <instancedMesh
        ref={caps}
        args={[undefined, undefined, MAX_PLANTS]}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
        <meshStandardMaterial
          color="#ae716f"
          emissive="#734a4d"
          emissiveIntensity={0.18}
          roughness={0.82}
        />
      </instancedMesh>
      <instancedMesh
        ref={spots}
        args={[undefined, undefined, MAX_PLANTS * MUSHROOM_SPOTS.length]}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 8, 6]} />
        <meshStandardMaterial color="#e7d8bd" roughness={0.9} />
      </instancedMesh>
    </>
  );
}

function GrassGardenVisuals({
  plants,
  runtime,
  reducedMotion,
}: {
  plants: readonly GardenPlant[];
  runtime: GardenVisualRuntime;
  reducedMotion: boolean;
}) {
  const bladesMesh = useRef<InstancedMesh>(null);
  const root = useRef(new Object3D());
  const blade = useRef(new Object3D());
  const matrix = useRef(new Matrix4());
  const motionById = useRef(new Map<string, PlantMotion>());

  useFrame((state) => {
    const mesh = bladesMesh.current;
    const rootObject = root.current;
    const bladeObject = blade.current;
    const combinedMatrix = matrix.current;
    if (!mesh) return;

    const elapsed = state.clock.elapsedTime;
    mesh.count = plants.length * GRASS_BLADES.length;
    plants.forEach((plant, plantIndex) => {
      let plantMotion = motionById.current.get(plant.id);
      if (!plantMotion) {
        plantMotion = { bornAt: elapsed, wasActive: false, pulseAt: elapsed };
        motionById.current.set(plant.id, plantMotion);
      }

      const active = runtime.activePlantIds.has(plant.id);
      if (active && !plantMotion.wasActive) plantMotion.pulseAt = elapsed;
      plantMotion.wasActive = active;
      const growth = reducedMotion
        ? 1
        : Math.min(1, (elapsed - plantMotion.bornAt) / 0.65);
      const pulseAge = elapsed - plantMotion.pulseAt;
      const pulse = active && !reducedMotion
        ? Math.exp(-pulseAge * 8) * Math.sin(pulseAge * 19) * 0.095
        : 0;
      const sway = reducedMotion
        ? 0
        : Math.sin(elapsed * 1.65 + plant.x * 2) * 0.025;

      rootObject.position.set(plant.x, 0.13, plant.z);
      rootObject.rotation.set(0, 0, sway + (active && !reducedMotion ? pulse : 0));
      rootObject.scale.setScalar(growth * (1 + pulse));
      rootObject.updateMatrix();

      GRASS_BLADES.forEach((bladeData, bladeIndex) => {
        const instance = plantIndex * GRASS_BLADES.length + bladeIndex;
        bladeObject.position.set(bladeData.x, bladeData.height / 2, bladeData.z);
        bladeObject.rotation.set(
          bladeData.leanX + (reducedMotion ? 0 : Math.sin(elapsed + bladeIndex) * 0.025),
          0,
          bladeData.lean + (active && !reducedMotion ? pulse * 0.22 : 0),
        );
        bladeObject.scale.set(0.68, bladeData.height, 0.68);
        bladeObject.updateMatrix();
        combinedMatrix.multiplyMatrices(rootObject.matrix, bladeObject.matrix);
        mesh.setMatrixAt(instance, combinedMatrix);
      });
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={bladesMesh}
      args={[undefined, undefined, MAX_PLANTS * GRASS_BLADES.length]}
      frustumCulled={false}
    >
      <coneGeometry args={[0.07, 1, 5]} />
      <meshStandardMaterial color="#829678" roughness={0.9} />
    </instancedMesh>
  );
}

type Particle = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  bornAt: number;
  size: number;
  color: string;
};

function PlaybackParticles({
  plants,
  runtime,
  reducedMotion,
}: {
  plants: readonly GardenPlant[];
  runtime: GardenVisualRuntime;
  reducedMotion: boolean;
}) {
  const instancedMesh = useRef<InstancedMesh>(null);
  const dummy = useMemo(() => new Object3D(), []);
  const color = useMemo<Color>(() => new ThreeColor(), []);
  const lastBurstStep = useRef(-1);
  const plantById = useMemo(
    () => new Map(plants.map((plant) => [plant.id, plant])),
    [plants],
  );
  const particles = useRef<Particle[]>(
    Array.from({ length: PARTICLE_CAPACITY }, () => ({
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      bornAt: -1_000,
      size: 0,
      color: "#e9ddc9",
    })),
  );

  useFrame((state) => {
    const mesh = instancedMesh.current;
    if (!mesh) return;

    const elapsed = state.clock.elapsedTime;
    const particlePool = particles.current;
    if (runtime.step !== lastBurstStep.current) {
      lastBurstStep.current = runtime.step;
      particlePool.forEach((particle) => {
        particle.bornAt = -1_000;
      });

      if (!reducedMotion) {
        let nextParticle = 0;
        for (const id of runtime.activePlantIds) {
          const plant = plantById.get(id);
          if (!plant) continue;

          for (let index = 0; index < PARTICLES_PER_NOTE; index += 1) {
            const particle = particlePool[nextParticle];
            const angle = index * 2.4 + nextParticle * 0.7;
            const speed = 0.24 + (index % 3) * 0.075;
            particle.x = plant.x;
            particle.y = {
              bell: 1.68,
              reed: 2.25,
              mushroom: 1.23,
              grass: 0.92,
            }[plant.species];
            particle.z = plant.z;
            particle.vx = Math.cos(angle) * speed;
            particle.vy = 0.36 + (index % 3) * 0.1;
            particle.vz = Math.sin(angle) * speed;
            particle.bornAt = elapsed;
            particle.size = 0.035 + (index % 2) * 0.012;
            particle.color = {
              bell: "#e2c7e9",
              reed: "#e5d7bd",
              mushroom: "#e4c4ae",
              grass: "#cad9b6",
            }[plant.species];
            nextParticle += 1;
          }
        }
      }
    }

    particlePool.forEach((particle, index) => {
      const age = elapsed - particle.bornAt;
      const life = Math.max(0, 1 - age / 0.68);
      const visible = age >= 0 && age < 0.68 && !reducedMotion;
      if (visible) {
        dummy.position.set(
          particle.x + particle.vx * age,
          particle.y + particle.vy * age - age * age * 0.4,
          particle.z + particle.vz * age,
        );
      } else {
        dummy.position.set(0, -100, 0);
      }
      dummy.scale.setScalar(visible ? particle.size * life : 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      color.set(particle.color);
      mesh.setColorAt(index, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={instancedMesh}
      args={[undefined, undefined, PARTICLE_CAPACITY]}
      frustumCulled={false}
    >
      <icosahedronGeometry args={[1, 0]} />
      <meshBasicMaterial
        transparent
        opacity={0.76}
        depthWrite={false}
        toneMapped={false}
      />
    </instancedMesh>
  );
}
