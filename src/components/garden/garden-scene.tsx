"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useCallback, useMemo, useRef } from "react";
import type { Group, Object3D } from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { useGardenStore } from "@/lib/garden-store";
import type { BellFlower } from "@/lib/garden-store";
import { loopTurnForStep, stepProgress } from "@/lib/garden-music";

export type GardenVisualRuntime = {
  step: number;
  activePlantIds: Set<string>;
};

type GardenSceneProps = {
  runtime: GardenVisualRuntime;
  onPlant: (plant: BellFlower) => void;
  reducedMotion: boolean;
};

export function GardenScene({ runtime, onPlant, reducedMotion }: GardenSceneProps) {
  const plants = useGardenStore((state) => state.plants);
  const addBellFlower = useGardenStore((state) => state.addBellFlower);

  const handleGroundTap = useCallback((event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    const { x, z } = event.point;
    const flower = addBellFlower(x, z);
    if (flower) onPlant(flower);
  }, [addBellFlower, onPlant]);

  return (
    <div className="garden-canvas absolute inset-0" data-testid="garden-canvas">
      <Canvas
        dpr={[1, 1.7]}
        camera={{ position: [0, 7.7, 9.4], fov: 40 }}
        gl={{ alpha: true, antialias: true, powerPreference: "low-power" }}
        onCreated={({ gl }) => {
          gl.setClearColor("#000000", 0);
        }}
      >
        <SceneContents
          plants={plants}
          runtime={runtime}
          onGroundTap={handleGroundTap}
          reducedMotion={reducedMotion}
        />
      </Canvas>
    </div>
  );
}

type SceneContentsProps = {
  plants: BellFlower[];
  runtime: GardenVisualRuntime;
  onGroundTap: (event: ThreeEvent<MouseEvent>) => void;
  reducedMotion: boolean;
};

function SceneContents({
  plants,
  runtime,
  onGroundTap,
  reducedMotion,
}: SceneContentsProps) {
  const playhead = useRef<Object3D>(null);
  const previousStep = useRef(-1);
  const stepStartedAt = useRef(0);

  useFrame((state) => {
    const ring = playhead.current;
    if (!ring || runtime.step < 0) return;
    if (runtime.step !== previousStep.current) {
      previousStep.current = runtime.step;
      stepStartedAt.current = state.clock.elapsedTime;
    }
    if (reducedMotion) return;

    const progress = stepProgress(state.clock.elapsedTime, stepStartedAt.current);
    const turns = loopTurnForStep(runtime.step, progress);
    ring.rotation.y = -turns * Math.PI * 2;
    ring.position.y = 0.22 + Math.sin(state.clock.elapsedTime * 1.8) * 0.018;
  });

  return (
    <>
      <ambientLight intensity={1.4} color="#dce8f4" />
      <directionalLight position={[-4, 8, 3]} intensity={3} color="#fff0d6" />
      <pointLight position={[3, 3, -3]} intensity={22} distance={12} color="#b4e5cf" />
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
      {plants.map((plant) => (
        <BellFlowerVisual
          key={plant.id}
          plant={plant}
          runtime={runtime}
          reducedMotion={reducedMotion}
        />
      ))}

    </>
  );
}

function IslandDetails() {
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

  return (
    <group>
      {stones.map((stone) => (
        <mesh key={stone.key} position={stone.position} scale={stone.scale}>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#cfb88f" roughness={0.9} />
        </mesh>
      ))}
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
  plant: BellFlower;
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
    const growth = reducedMotion
      ? 1
      : Math.min(1, (elapsed - bornAt.current) / 0.85);

    if (active && !wasActive.current) pulseStartedAt.current = elapsed;
    wasActive.current = active;

    const pulseAge = elapsed - pulseStartedAt.current;
    const pulse = active && !reducedMotion
      ? Math.exp(-pulseAge * 8) * Math.sin(pulseAge * 17) * 0.2
      : 0;
    const sway = reducedMotion ? 0 : Math.sin(elapsed * 1.25 + plant.x * 2) * 0.035;

    group.scale.setScalar(growth * (1 + pulse));
    group.rotation.z = sway;
    group.position.y = 0.13 + (active && !reducedMotion ? Math.max(0, pulse) * 0.3 : 0);
    if (bell.current) {
      bell.current.rotation.z = reducedMotion ? 0 : Math.sin(elapsed * 1.7) * 0.05;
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
