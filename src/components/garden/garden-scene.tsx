"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { Color as ThreeColor, Matrix4, Object3D } from "three";
import type { Color, Group, InstancedMesh } from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { useGardenStore } from "@/lib/garden-store";
import type { GardenPlant } from "@/lib/garden-store";
import {
  DEFAULT_TEMPO,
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
  reducedMotion: boolean;
  isNight: boolean;
};

export function GardenScene({
  runtime,
  onPlant,
  reducedMotion,
  isNight,
}: GardenSceneProps) {
  const plants = useGardenStore((state) => state.plants);
  const plantAt = useGardenStore((state) => state.plantAt);

  const handleGroundTap = useCallback((event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    const { x, z } = event.point;
    const plant = plantAt(x, z);
    if (plant) onPlant(plant);
  }, [onPlant, plantAt]);

  return (
    <div className="garden-canvas absolute inset-0" data-testid="garden-canvas">
      <Canvas
        dpr={[1, 1.45]}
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
};

const PARTICLES_PER_NOTE = 6;
const PARTICLE_CAPACITY = MAX_VOICES_PER_STEP * PARTICLES_PER_NOTE;
const REED_STALKS = [
  { x: -0.26, z: 0.02, height: 1.58, lean: -0.18 },
  { x: 0, z: -0.04, height: 2.08, lean: 0.02 },
  { x: 0.25, z: 0.04, height: 1.72, lean: 0.2 },
] as const;

function SceneContents({
  plants,
  runtime,
  onGroundTap,
  reducedMotion,
  isNight,
}: SceneContentsProps) {
  const playhead = useRef<Object3D>(null);
  const previousStep = useRef(-1);
  const stepStartedAt = useRef(0);
  const bellFlowers = useMemo(
    () => plants.filter((plant) => plant.species === "bell"),
    [plants],
  );
  const reeds = useMemo(
    () => plants.filter((plant) => plant.species === "reed"),
    [plants],
  );

  useFrame((state) => {
    const ring = playhead.current;
    if (!ring || runtime.step < 0) return;
    if (runtime.step !== previousStep.current) {
      previousStep.current = runtime.step;
      stepStartedAt.current = state.clock.elapsedTime;
    }
    if (reducedMotion) return;

    const progress = stepProgress(state.clock.elapsedTime, stepStartedAt.current, DEFAULT_TEMPO);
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
      {bellFlowers.map((plant) => (
        <BellFlowerVisual
          key={plant.id}
          plant={plant}
          runtime={runtime}
          reducedMotion={reducedMotion}
        />
      ))}
      <ReedGardenVisuals
        plants={reeds}
        runtime={runtime}
        reducedMotion={reducedMotion}
      />
      <PlaybackParticles
        plants={plants}
        runtime={runtime}
        reducedMotion={reducedMotion}
      />
      <EffectComposer
        multisampling={0}
        resolutionScale={0.55}
      >
        <Bloom
          intensity={0.55}
          luminanceThreshold={0.84}
          luminanceSmoothing={0.18}
          mipmapBlur
          levels={3}
        />
      </EffectComposer>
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

function BellFlowerVisual({
  plant,
  runtime,
  reducedMotion,
}: {
  plant: GardenPlant;
  runtime: GardenVisualRuntime;
  reducedMotion: boolean;
}) {
  const flower = useRef<Group>(null);
  const bell = useRef<Group>(null);
  const bornAt = useRef<number | null>(null);
  const wasActive = useRef(false);
  const pulseStartedAt = useRef(0);

  useFrame((state) => {
    const group = flower.current;
    if (!group) return;

    const elapsed = state.clock.elapsedTime;
    const active = runtime.activePlantIds.has(plant.id);
    bornAt.current ??= elapsed;
    const growth = reducedMotion ? 1 : Math.min(1, (elapsed - bornAt.current) / 0.85);
    if (active && !wasActive.current) pulseStartedAt.current = elapsed;
    wasActive.current = active;

    const pulseAge = elapsed - pulseStartedAt.current;
    const pulse = active && !reducedMotion
      ? Math.exp(-pulseAge * 8) * Math.sin(pulseAge * 17) * 0.2
      : 0;
    const sway = reducedMotion ? 0 : Math.sin(elapsed * 1.25 + plant.x * 2) * 0.035;

    group.scale.setScalar(growth * (1 + pulse));
    group.rotation.z = sway + (active && !reducedMotion ? pulse * 0.45 : 0);
    group.position.y = 0.13 + (active && !reducedMotion ? Math.max(0, pulse) * 0.42 : 0);
    if (bell.current) {
      bell.current.rotation.z = reducedMotion
        ? 0
        : Math.sin(elapsed * 1.7 + plant.z) * 0.05 + (active ? pulse * 0.5 : 0);
    }
  });

  return (
    <group ref={flower} position={[plant.x, 0.13, plant.z]} scale={0.01}>
      <mesh position={[0, 0.73, 0]} castShadow>
        <cylinderGeometry args={[0.035, 0.07, 1.35, 8]} />
        <meshStandardMaterial color="#568469" roughness={0.86} />
      </mesh>
      <mesh position={[-0.14, 0.42, 0]} rotation={[0.15, 0, 0.65]} scale={[0.22, 0.075, 0.11]} castShadow>
        <sphereGeometry args={[1, 12, 8]} />
        <meshStandardMaterial color="#82a978" roughness={0.8} />
      </mesh>
      <mesh position={[0.15, 0.65, 0]} rotation={[-0.1, 0, -0.62]} scale={[0.2, 0.07, 0.1]} castShadow>
        <sphereGeometry args={[1, 12, 8]} />
        <meshStandardMaterial color="#709c73" roughness={0.8} />
      </mesh>

      <group ref={bell} position={[0, 1.4, 0]}>
        <mesh castShadow>
          <sphereGeometry args={[0.34, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.82]} />
          <meshStandardMaterial
            color="#dcb9ef"
            emissive="#8357a0"
            emissiveIntensity={0.34}
            roughness={0.42}
          />
        </mesh>
        <mesh position={[0, -0.22, 0]} castShadow>
          <torusGeometry args={[0.265, 0.055, 8, 24]} />
          <meshStandardMaterial color="#f0d7fa" roughness={0.4} />
        </mesh>
        <mesh position={[0, -0.31, 0]}>
          <sphereGeometry args={[0.07, 12, 8]} />
          <meshStandardMaterial color="#f6dfa3" emissive="#f4dc9b" emissiveIntensity={0.25} />
        </mesh>
      </group>
    </group>
  );
}

type ReedMotion = { bornAt: number; wasActive: boolean; pulseAt: number };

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
  const motionById = useRef(new Map<string, ReedMotion>());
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
            particle.y = plant.species === "reed" ? 2.25 : 1.68;
            particle.z = plant.z;
            particle.vx = Math.cos(angle) * speed;
            particle.vy = 0.36 + (index % 3) * 0.1;
            particle.vz = Math.sin(angle) * speed;
            particle.bornAt = elapsed;
            particle.size = 0.035 + (index % 2) * 0.012;
            particle.color = plant.species === "reed" ? "#e5d7bd" : "#e2c7e9";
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
