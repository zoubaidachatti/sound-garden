"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Color as ThreeColor,
  Matrix4,
  Object3D,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from "three";
import type { Camera, Color, InstancedMesh, MeshBasicMaterial, PointLight } from "three";
import { useGardenStore } from "@/lib/garden-store";
import type { GardenPlant } from "@/lib/garden-store";
import {
  MAX_PLANTS,
  MAX_VOICES_PER_STEP,
  loopTurnForStep,
  stepProgress,
} from "@/lib/garden-music";
import { Bloom, EffectComposer } from "@react-three/postprocessing";

type SwarmGuideTarget = {
  x: number;
  z: number;
  dragging: boolean;
  expiresAtMs: number;
};

export type GardenVisualRuntime = {
  step: number;
  activePlantIds: Set<string>;
  lastHeardAtMs: number;
};

type GardenInteractionRuntime = {
  guideTarget: SwarmGuideTarget | null;
  activityUntilMs: number;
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
  playbackMode: "fireflies" | "loop";
  onFireflyLand: (plantId: string) => void;
  onSwarmGuided: () => void;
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
  playbackMode,
  onFireflyLand,
  onSwarmGuided,
}: GardenSceneProps) {
  const plants = useGardenStore((state) => state.plants);
  const [interactionReady, setInteractionReady] = useState(false);
  const interaction = useRef<GardenInteractionRuntime>({
    guideTarget: null,
    activityUntilMs: 0,
  });
  const reportInteractionReady = useCallback((ready: boolean) => {
    setInteractionReady(ready);
  }, []);
  const coarsePointer = useSyncExternalStore(
    subscribeToCoarsePointer,
    getCoarsePointerPreference,
    getServerCoarsePointerPreference,
  );

  return (
    <div
      className="garden-canvas absolute inset-0"
      data-testid="garden-canvas"
      data-garden-interactions-ready={interactionReady ? "true" : undefined}
    >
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
          interaction={interaction}
          onPlant={onPlant}
          onGardenFull={onGardenFull}
          onRemove={onRemove}
          removeMode={removeMode}
          isInteractionDisabled={isInteractionDisabled}
          onSwarmGuided={onSwarmGuided}
          playbackMode={playbackMode}
          onInteractionReady={reportInteractionReady}
          reducedMotion={reducedMotion}
          isNight={isNight}
          tempo={tempo}
          onFireflyLand={onFireflyLand}
        />
      </Canvas>
    </div>
  );
}

type SceneContentsProps = {
  plants: GardenPlant[];
  runtime: GardenVisualRuntime;
  interaction: { current: GardenInteractionRuntime };
  onPlant: (plant: GardenPlant) => void;
  onGardenFull: () => void;
  onRemove: (id: string) => void;
  removeMode: boolean;
  isInteractionDisabled: boolean;
  onSwarmGuided: () => void;
  playbackMode: "fireflies" | "loop";
  onInteractionReady: (ready: boolean) => void;
  reducedMotion: boolean;
  isNight: boolean;
  tempo: number;
  onFireflyLand: (plantId: string) => void;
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
  interaction,
  onPlant,
  onGardenFull,
  onRemove,
  removeMode,
  isInteractionDisabled,
  onSwarmGuided,
  playbackMode,
  onInteractionReady,
  reducedMotion,
  isNight,
  tempo,
  onFireflyLand,
}: SceneContentsProps) {
  const playhead = useRef<Object3D>(null);
  const cameraHome = useRef(new Vector3(0, 7.7, 9.4));
  const previousStep = useRef(-1);
  const stepStartedAt = useRef(0);
  const previousTempo = useRef(tempo);
  const sceneWidth = useThree((state) => state.size.width);
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const plantAt = useGardenStore((state) => state.plantAt);
  const gesture = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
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

  useEffect(() => {
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const groundPlane = new Plane(new Vector3(0, 1, 0), -0.125);
    const hit = new Vector3();

    const worldPoint = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width === 0 || bounds.height === 0) return null;
      pointer.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera as unknown as Camera);
      return raycaster.ray.intersectPlane(groundPlane, hit)
        ? { x: hit.x, z: hit.z }
        : null;
    };

    const placeOrRemove = (point: { x: number; z: number }) => {
      if (removeMode) {
        let nearestPlant: GardenPlant | null = null;
        let nearestDistance = Infinity;
        for (const plant of plants) {
          const distance = Math.hypot(plant.x - point.x, plant.z - point.z);
          if (distance < nearestDistance) {
            nearestPlant = plant;
            nearestDistance = distance;
          }
        }
        if (nearestPlant && nearestDistance <= 0.9) onRemove(nearestPlant.id);
        return;
      }

      const plant = plantAt(point.x, point.z);
      if (plant) onPlant(plant);
      else onGardenFull();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (isInteractionDisabled || event.button !== 0) return;
      const point = worldPoint(event);
      if (!point) return;
      gesture.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        dragging: false,
      };
      canvas.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      const activeGesture = gesture.current;
      if (
        !activeGesture
        || activeGesture.pointerId !== event.pointerId
        || isInteractionDisabled
      ) return;
      const point = worldPoint(event);
      const distance = Math.hypot(
        event.clientX - activeGesture.startX,
        event.clientY - activeGesture.startY,
      );
      if (!activeGesture.dragging && distance < 9) return;
      if (!activeGesture.dragging) {
        activeGesture.dragging = true;
        onSwarmGuided();
      }
      if (point) {
        interaction.current.guideTarget = {
          ...point,
          dragging: true,
          expiresAtMs: 0,
        };
      }
      interaction.current.activityUntilMs = performance.now() + 2_500;
    };

    const onPointerUp = (event: PointerEvent) => {
      const activeGesture = gesture.current;
      if (!activeGesture || activeGesture.pointerId !== event.pointerId) return;
      const point = worldPoint(event);
      gesture.current = null;
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      interaction.current.activityUntilMs = performance.now() + 2_500;

      if (activeGesture.dragging) {
        const finalPoint = point ?? interaction.current.guideTarget;
        if (finalPoint) {
          interaction.current.guideTarget = {
            ...finalPoint,
            dragging: false,
            expiresAtMs: performance.now() + 1_800,
          };
        }
        return;
      }

      interaction.current.guideTarget = null;
      if (!isInteractionDisabled && point) placeOrRemove(point);
    };

    const onPointerCancel = () => {
      gesture.current = null;
      if (interaction.current.guideTarget) {
        interaction.current.guideTarget = {
          ...interaction.current.guideTarget,
          dragging: false,
          expiresAtMs: performance.now() + 700,
        };
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    onInteractionReady(true);
    return () => {
      onInteractionReady(false);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
    };
  }, [
    camera,
    canvas,
    interaction,
    isInteractionDisabled,
    onGardenFull,
    onPlant,
    onRemove,
    onSwarmGuided,
    onInteractionReady,
    plantAt,
    plants,
    removeMode,
  ]);

  useFrame((state, delta) => {
    const ring = playhead.current;
    const elapsed = state.clock.elapsedTime;
    const idle = performance.now() >= interaction.current.activityUntilMs;
    const drift = playbackMode === "fireflies" && !reducedMotion && idle;
    const driftX = drift ? Math.sin(elapsed * 0.1) * 0.42 : 0;
    const driftY = drift ? Math.sin(elapsed * 0.07 + 0.8) * 0.18 : 0;
    const driftZ = drift ? Math.cos(elapsed * 0.075) * 0.32 : 0;
    state.camera.position.x += (
      cameraHome.current.x + driftX - state.camera.position.x
    ) * Math.min(1, delta * 0.5);
    state.camera.position.y += (
      cameraHome.current.y + driftY - state.camera.position.y
    ) * Math.min(1, delta * 0.5);
    state.camera.position.z += (
      cameraHome.current.z + driftZ - state.camera.position.z
    ) * Math.min(1, delta * 0.5);
    state.camera.lookAt(0, 0.3, 0);

    if (!ring || runtime.step < 0) return;
    if (runtime.step !== previousStep.current) {
      previousStep.current = runtime.step;
      stepStartedAt.current = elapsed;
      previousTempo.current = tempo;
    } else if (tempo !== previousTempo.current) {
      const progress = stepProgress(elapsed, stepStartedAt.current, previousTempo.current);
      stepStartedAt.current = elapsed - progress * (60 / tempo);
      previousTempo.current = tempo;
    }
    if (reducedMotion) return;

    const progress = stepProgress(elapsed, stepStartedAt.current, tempo);
    const turns = loopTurnForStep(runtime.step, progress);
    ring.rotation.y = -turns * Math.PI * 2;
    ring.position.y = 0.22 + Math.sin(elapsed * 1.8) * 0.018;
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
        allPlants={plants}
        runtime={runtime}
        reducedMotion={reducedMotion}
        enableReactions={playbackMode === "fireflies"}
      />
      {playbackMode === "fireflies" && (
        <>
          <FireflySwarm
            plants={plants}
            interaction={interaction}
            reducedMotion={reducedMotion}
            onLand={onFireflyLand}
          />
          <LandingReactions
            plants={plants}
            runtime={runtime}
            reducedMotion={reducedMotion}
          />
        </>
      )}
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
        ? Math.exp(-pulseAge * 6.5) * Math.sin(pulseAge * 15) * 0.42
        : 0;
      const sway = reducedMotion
        ? 0
        : Math.sin(elapsed * 1.25 + plant.x * 2) * 0.035;

      rootObject.position.set(
        plant.x,
        0.13 + (active && !reducedMotion ? Math.max(0, pulse) * 0.78 : 0),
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
        ? Math.exp(-pulseAge * 4.8) * Math.sin(pulseAge * 12) * 0.3
        : 0;
      const sway = reducedMotion
        ? 0
        : Math.sin(elapsed * 0.9 + plant.x * 1.5) * 0.045;

      rootObject.position.set(
        plant.x,
        0.13 + (active && !reducedMotion ? Math.max(0, pulse) * 0.55 : 0),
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
        ? Math.exp(-pulseAge * 5.5) * Math.sin(pulseAge * 13) * 0.28
        : 0;
      const sway = reducedMotion ? 0 : Math.sin(elapsed * 0.8 + plant.z) * 0.018;

      rootObject.position.set(
        plant.x,
        0.13 + (active && !reducedMotion ? Math.max(0, pulse) * 0.48 : 0),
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
  allPlants,
  runtime,
  reducedMotion,
  enableReactions,
}: {
  plants: readonly GardenPlant[];
  allPlants: readonly GardenPlant[];
  runtime: GardenVisualRuntime;
  reducedMotion: boolean;
  enableReactions: boolean;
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
    const activeSources = enableReactions
      ? allPlants.filter((plant) => runtime.activePlantIds.has(plant.id))
      : [];
    const reactionStrength = enableReactions
      ? Math.exp(-Math.max(0, performance.now() - runtime.lastHeardAtMs) / 360)
      : 0;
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
        ? Math.exp(-pulseAge * 6) * Math.sin(pulseAge * 17) * 0.21
        : 0;
      const sway = reducedMotion
        ? 0
        : Math.sin(elapsed * 1.65 + plant.x * 2) * 0.025;
      let nearbyLeanX = 0;
      let nearbyLeanZ = 0;
      if (enableReactions && !reducedMotion && activeSources.length > 0) {
        for (const source of activeSources) {
          const dx = plant.x - source.x;
          const dz = plant.z - source.z;
          const distance = Math.hypot(dx, dz);
          if (distance > 2.15) continue;
          const force = Math.exp(-distance * 1.35) * reactionStrength * 0.85;
          nearbyLeanX += (distance < 0.08 ? 0.4 : dz / distance) * force;
          nearbyLeanZ += (distance < 0.08 ? 0.5 : -dx / distance) * force;
        }
      }

      rootObject.position.set(plant.x, 0.13, plant.z);
      rootObject.rotation.set(0, 0, sway + (active && !reducedMotion ? pulse : 0));
      rootObject.scale.setScalar(growth * (1 + pulse));
      rootObject.updateMatrix();

      GRASS_BLADES.forEach((bladeData, bladeIndex) => {
        const instance = plantIndex * GRASS_BLADES.length + bladeIndex;
        bladeObject.position.set(bladeData.x, bladeData.height / 2, bladeData.z);
        bladeObject.rotation.set(
          bladeData.leanX
            + nearbyLeanX
            + (reducedMotion ? 0 : Math.sin(elapsed + bladeIndex) * 0.025),
          0,
          bladeData.lean + nearbyLeanZ + (active && !reducedMotion ? pulse * 0.5 : 0),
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

const FIREFLY_COUNT = 12;
const FIREFLY_PALETTE = ["#efffa5", "#c4ffd5", "#fff0b7"] as const;

type FireflyAgent = {
  x: number;
  y: number;
  z: number;
  targetX: number;
  targetZ: number;
  targetPlantId: string | null;
  lastPlantId: string | null;
  nextPlanAt: number;
  landedUntil: number;
  visits: number;
  phase: number;
};

function createFireflies(): FireflyAgent[] {
  return Array.from({ length: FIREFLY_COUNT }, (_, index) => {
    const phase = (index / FIREFLY_COUNT) * Math.PI * 2;
    return {
      x: Math.cos(phase) * (0.25 + (index % 4) * 0.16),
      y: 0.72 + (index % 3) * 0.12,
      z: Math.sin(phase) * (0.25 + (index % 4) * 0.16),
      targetX: Math.cos(phase) * 2.2,
      targetZ: Math.sin(phase) * 2.2,
      targetPlantId: null,
      lastPlantId: null,
      nextPlanAt: 0,
      landedUntil: 0,
      visits: 0,
      phase: index * 1.71,
    };
  });
}

function FireflySwarm({
  plants,
  interaction,
  reducedMotion,
  onLand,
}: {
  plants: readonly GardenPlant[];
  interaction: { current: GardenInteractionRuntime };
  reducedMotion: boolean;
  onLand: (plantId: string) => void;
}) {
  const mesh = useRef<InstancedMesh>(null);
  const leaderLight = useRef<PointLight>(null);
  const dummy = useMemo(() => new Object3D(), []);
  const color = useMemo<Color>(() => new ThreeColor(), []);
  const fireflies = useRef(createFireflies());
  const plantsById = useMemo(() => new Map(plants.map((plant) => [plant.id, plant])), [plants]);

  useFrame((state, delta) => {
    const instancedMesh = mesh.current;
    if (!instancedMesh) return;

    const elapsed = state.clock.elapsedTime;
    const now = performance.now();
    const guide = interaction.current.guideTarget;
    const guided = Boolean(guide && (guide.dragging || now < guide.expiresAtMs));
    let guidedPlant: GardenPlant | null = null;
    if (guided && guide) {
      let nearestDistance = Infinity;
      for (const plant of plants) {
        const distance = Math.hypot(plant.x - guide.x, plant.z - guide.z);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          guidedPlant = plant;
        }
      }
      if (nearestDistance > 0.68) guidedPlant = null;
    }

    const agents = fireflies.current;
    instancedMesh.count = agents.length;
    let strongestPulse = 0;
    for (const [index, agent] of agents.entries()) {
      if (guided && guide) {
        const desiredPlantId = index === 0 ? guidedPlant?.id ?? null : null;
        if (agent.targetPlantId !== desiredPlantId) {
          agent.targetPlantId = desiredPlantId;
          agent.landedUntil = 0;
        }
        if (desiredPlantId && guidedPlant) {
          agent.targetX = guidedPlant.x;
          agent.targetZ = guidedPlant.z;
        } else {
          const spread = 0.24 + (index % 4) * 0.09;
          const angle = agent.phase + elapsed * 0.3;
          agent.targetX = guide.x + Math.cos(angle) * spread;
          agent.targetZ = guide.z + Math.sin(angle) * spread;
        }
      } else {
        if (agent.targetPlantId && !plantsById.has(agent.targetPlantId)) {
          agent.targetPlantId = null;
          agent.landedUntil = 0;
        }
        if (agent.landedUntil > 0 && elapsed >= agent.landedUntil) {
          agent.targetPlantId = null;
          agent.landedUntil = 0;
          agent.nextPlanAt = elapsed;
        }
        if (agent.nextPlanAt <= elapsed && agent.landedUntil === 0) {
          agent.visits += 1;
          const choices = plants.length > 1
            ? plants.filter((plant) => plant.id !== agent.lastPlantId)
            : plants;
          const plant = choices.length > 0
            ? choices[(index + agent.visits * 3) % choices.length]
            : undefined;
          agent.targetPlantId = plant?.id ?? null;
          if (plant) {
            agent.targetX = plant.x;
            agent.targetZ = plant.z;
            agent.nextPlanAt = elapsed + 9;
          } else {
            const angle = agent.phase + agent.visits * 2.37;
            const radius = 1.2 + ((index + agent.visits) % 4) * 0.47;
            agent.targetX = Math.cos(angle) * radius;
            agent.targetZ = Math.sin(angle) * radius;
            agent.nextPlanAt = elapsed + 3.2;
          }
        }
      }

      const targetPlant = agent.targetPlantId
        ? plantsById.get(agent.targetPlantId)
        : undefined;
      const distance = Math.hypot(agent.targetX - agent.x, agent.targetZ - agent.z);
      if (targetPlant && distance < 0.24 && agent.landedUntil <= elapsed) {
        agent.x = targetPlant.x;
        agent.z = targetPlant.z;
        agent.lastPlantId = targetPlant.id;
        agent.landedUntil = elapsed + 0.58 + (index % 4) * 0.09;
        agent.nextPlanAt = agent.landedUntil;
        onLand(targetPlant.id);
      }

      const landed = agent.landedUntil > elapsed && Boolean(targetPlant);
      if (landed && targetPlant) {
        agent.x = targetPlant.x;
        agent.z = targetPlant.z;
        agent.y = 0.38 + Math.sin(elapsed * 4 + agent.phase) * 0.025;
        strongestPulse = Math.max(strongestPulse, 1);
      } else {
        const motionRate = reducedMotion ? 0.45 : 1.75;
        const follow = Math.min(1, 1 - Math.exp(-motionRate * delta));
        agent.x += (agent.targetX - agent.x) * follow;
        agent.z += (agent.targetZ - agent.z) * follow;
        const hover = reducedMotion ? 0 : Math.sin(elapsed * 2.8 + agent.phase) * 0.1;
        agent.y += (0.88 + hover - agent.y) * Math.min(1, delta * 2.5);
      }

      const glow = 0.78 + (reducedMotion ? 0 : Math.sin(elapsed * 4 + agent.phase) * 0.18);
      dummy.position.set(agent.x, agent.y, agent.z);
      dummy.scale.setScalar(0.055 * glow);
      dummy.updateMatrix();
      instancedMesh.setMatrixAt(index, dummy.matrix);
      color.set(FIREFLY_PALETTE[index % FIREFLY_PALETTE.length]);
      instancedMesh.setColorAt(index, color);
    }

    instancedMesh.instanceMatrix.needsUpdate = true;
    if (instancedMesh.instanceColor) instancedMesh.instanceColor.needsUpdate = true;
    if (leaderLight.current) {
      const leader = agents[0];
      leaderLight.current.position.set(leader.x, leader.y, leader.z);
      leaderLight.current.intensity = strongestPulse > 0 ? 8 : 3.3;
    }
  });

  return (
    <>
      <instancedMesh
        ref={mesh}
        args={[undefined, undefined, FIREFLY_COUNT]}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 10, 8]} />
        <meshBasicMaterial
          color="#efffa5"
          transparent
          opacity={0.96}
          toneMapped={false}
        />
      </instancedMesh>
      <pointLight ref={leaderLight} color="#dfff9f" intensity={3.3} distance={3.8} />
    </>
  );
}

type LandingBurst = {
  plant: GardenPlant;
  startedAt: number;
};

function LandingReactions({
  plants,
  runtime,
  reducedMotion,
}: {
  plants: readonly GardenPlant[];
  runtime: GardenVisualRuntime;
  reducedMotion: boolean;
}) {
  const rippleMesh = useRef<InstancedMesh>(null);
  const burstMesh = useRef<InstancedMesh>(null);
  const rippleMaterial = useRef<MeshBasicMaterial>(null);
  const burstMaterial = useRef<MeshBasicMaterial>(null);
  const burstLight = useRef<PointLight>(null);
  const dummy = useMemo(() => new Object3D(), []);
  const color = useMemo<Color>(() => new ThreeColor(), []);
  const plantsById = useMemo(() => new Map(plants.map((plant) => [plant.id, plant])), [plants]);
  const lastStep = useRef(-1);
  const bursts = useRef<LandingBurst[]>([]);

  useFrame((state) => {
    const ripples = rippleMesh.current;
    const flashes = burstMesh.current;
    if (!ripples || !flashes) return;
    const elapsed = state.clock.elapsedTime;

    if (runtime.step !== lastStep.current) {
      lastStep.current = runtime.step;
      const newBursts = [...runtime.activePlantIds]
        .map((id) => plantsById.get(id))
        .filter((plant): plant is GardenPlant => Boolean(plant))
        .map((plant) => ({ plant, startedAt: elapsed }));
      bursts.current = [...bursts.current, ...newBursts].slice(-MAX_VOICES_PER_STEP);
    }

    const liveBursts = reducedMotion
      ? []
      : bursts.current.filter((burst) => elapsed - burst.startedAt < 1.05);
    bursts.current = liveBursts;
    ripples.count = liveBursts.length;
    flashes.count = liveBursts.length;
    let maximumOpacity = 0;
    let lightIntensity = 0;

    liveBursts.forEach((burst, index) => {
      const age = elapsed - burst.startedAt;
      const fade = Math.max(0, 1 - age / 1.05);
      const tone = {
        bell: "#d9b8ed",
        reed: "#d1f4dd",
        mushroom: "#ffc5a4",
        grass: "#d6f1a4",
      }[burst.plant.species];
      dummy.position.set(burst.plant.x, 0.16, burst.plant.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.setScalar(0.12 + age * 2.3);
      dummy.updateMatrix();
      ripples.setMatrixAt(index, dummy.matrix);
      color.set(tone);
      ripples.setColorAt(index, color);

      const plantHeight = {
        bell: 1.68,
        reed: 2.25,
        mushroom: 1.23,
        grass: 0.92,
      }[burst.plant.species];
      dummy.position.set(burst.plant.x, plantHeight, burst.plant.z);
      dummy.rotation.set(0, elapsed * 1.7, 0);
      dummy.scale.setScalar(0.18 + (1 - fade) * 0.95);
      dummy.updateMatrix();
      flashes.setMatrixAt(index, dummy.matrix);
      flashes.setColorAt(index, color);
      maximumOpacity = Math.max(maximumOpacity, fade);
      lightIntensity += fade * 9;
    });

    ripples.instanceMatrix.needsUpdate = true;
    flashes.instanceMatrix.needsUpdate = true;
    if (ripples.instanceColor) ripples.instanceColor.needsUpdate = true;
    if (flashes.instanceColor) flashes.instanceColor.needsUpdate = true;
    if (rippleMaterial.current) rippleMaterial.current.opacity = maximumOpacity * 0.64;
    if (burstMaterial.current) burstMaterial.current.opacity = maximumOpacity * 0.85;

    if (burstLight.current) {
      const brightest = liveBursts.at(-1);
      if (brightest) {
        const height = {
          bell: 1.68,
          reed: 2.25,
          mushroom: 1.23,
          grass: 0.92,
        }[brightest.plant.species];
        burstLight.current.position.set(brightest.plant.x, height, brightest.plant.z);
      }
      burstLight.current.intensity = Math.min(24, lightIntensity);
    }
  });

  return (
    <>
      <instancedMesh
        ref={rippleMesh}
        args={[undefined, undefined, MAX_VOICES_PER_STEP]}
        frustumCulled={false}
      >
        <torusGeometry args={[1, 0.035, 7, 48]} />
        <meshBasicMaterial
          ref={rippleMaterial}
          color="#d6ffb5"
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>
      <instancedMesh
        ref={burstMesh}
        args={[undefined, undefined, MAX_VOICES_PER_STEP]}
        frustumCulled={false}
      >
        <icosahedronGeometry args={[1, 1]} />
        <meshBasicMaterial
          ref={burstMaterial}
          color="#f0ffd0"
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>
      <pointLight ref={burstLight} color="#d9ffc0" intensity={0} distance={5.5} />
    </>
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
