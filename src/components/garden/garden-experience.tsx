"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { startGardenAudio } from "@/lib/garden-audio";
import type { GardenAudioEngine } from "@/lib/garden-audio";
import { MAX_PLANTS } from "@/lib/garden-music";
import { useGardenStore } from "@/lib/garden-store";
import type { GardenVisualRuntime } from "./garden-scene";

const GardenScene = dynamic(
  () => import("./garden-scene").then((module) => module.GardenScene),
  { ssr: false, loading: () => null },
);

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeToMotionPreference(onChange: () => void) {
  const preference = window.matchMedia(REDUCED_MOTION_QUERY);
  preference.addEventListener("change", onChange);
  return () => preference.removeEventListener("change", onChange);
}

function getMotionPreference() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getServerMotionPreference() {
  return false;
}

export function GardenExperience() {
  const plants = useGardenStore((state) => state.plants);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [announcement, setAnnouncement] = useState("Your garden is ready to grow.");
  const [currentStep, setCurrentStep] = useState<number | null>(null);
  const systemReducedMotion = useSyncExternalStore(
    subscribeToMotionPreference,
    getMotionPreference,
    getServerMotionPreference,
  );
  const [motionOverride, setMotionOverride] = useState<boolean | null>(null);
  const reducedMotion = motionOverride ?? systemReducedMotion;
  const [audioEngine, setAudioEngine] = useState<GardenAudioEngine | null>(null);
  const visualRuntime = useMemo<GardenVisualRuntime>(() => ({
    step: -1,
    activePlantIds: new Set(),
  }), []);

  useEffect(() => () => audioEngine?.dispose(), [audioEngine]);

  const onPlant = useCallback((plant: { step: number }) => {
    const count = useGardenStore.getState().plants.length;
    setAnnouncement(
      `${count} ${count === 1 ? "bell flower" : "bell flowers"} planted on loop step ${plant.step + 1}.`,
    );
  }, []);

  const onPlaybackStep = useCallback((step: number, plantIds: readonly string[]) => {
    setCurrentStep(step);
    if (plantIds.length > 0) {
      setAnnouncement(`Bell flower played on loop step ${step + 1}.`);
    }
  }, []);

  const enterGarden = useCallback(async () => {
    if (isPlaying || isStarting) return;
    setIsStarting(true);
    try {
      const engine = await startGardenAudio({
        readPlants: () => useGardenStore.getState().plants,
        onDraw: ({ step, plantIds }) => {
          visualRuntime.step = step;
          visualRuntime.activePlantIds.clear();
          plantIds.forEach((id) => visualRuntime.activePlantIds.add(id));
          onPlaybackStep(step, plantIds);
        },
      });
      setAudioEngine(engine);
      setIsPlaying(true);
    } catch (error) {
      console.error("Could not start garden audio.", error);
      setAnnouncement("Audio could not start. Check your browser sound settings and try again.");
    } finally {
      setIsStarting(false);
    }
  }, [isPlaying, isStarting, onPlaybackStep, visualRuntime]);

  const toggleMotion = useCallback(() => {
    setMotionOverride(!reducedMotion);
  }, [reducedMotion]);

  return (
    <main className="relative isolate h-[100dvh] min-h-[560px] w-full overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 opacity-60"
        style={{
          background:
            "radial-gradient(ellipse at 50% 57%, rgba(181, 227, 174, .12), transparent 34%)",
        }}
      />
      <GardenScene
        runtime={visualRuntime}
        onPlant={onPlant}
        reducedMotion={reducedMotion}
      />

      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8 sm:pt-8">
        <div className="pointer-events-auto">
          <div className="flex items-center gap-2.5">
            <span className="soft-glow grid size-9 place-items-center rounded-full border border-lime-100/20 bg-lime-100/10 text-lime-100">
              <span aria-hidden="true" className="text-lg">✳</span>
            </span>
            <div>
              <p className="text-sm font-semibold tracking-[0.12em] text-white">SOUND GARDEN</p>
              <p className="mt-0.5 text-[11px] tracking-wide text-slate-300/75">A living little instrument</p>
            </div>
          </div>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMotion}
            className="hidden rounded-full border border-white/10 bg-slate-950/25 px-3 py-2 text-xs text-slate-200/80 transition hover:bg-white/10 sm:inline-flex"
            aria-pressed={reducedMotion}
          >
            {reducedMotion ? "Still garden" : "Gentle motion"}
          </button>
          <button
            type="button"
            onClick={enterGarden}
            disabled={isStarting}
            aria-label={isPlaying ? "Garden is playing" : "Enter the garden"}
            className="rounded-full border border-lime-100/30 bg-lime-100 px-4 py-2.5 text-xs font-semibold tracking-wide text-slate-900 shadow-[0_8px_28px_rgba(181,227,174,.22)] transition hover:bg-white disabled:cursor-wait disabled:opacity-70 sm:px-5 sm:text-sm"
          >
            {isStarting ? "Waking up..." : isPlaying ? "♪ Garden is playing" : "Enter the garden"}
          </button>
        </div>
      </header>

      <section className="pointer-events-none absolute inset-x-0 top-[17%] z-[1] mx-auto max-w-xl px-5 text-center sm:top-[16%]">
        <p className="text-[10px] font-medium uppercase tracking-[0.32em] text-lime-100/65 sm:text-xs">
          Your own small soundscape
        </p>
        <h1 className="mt-3 font-serif text-[clamp(2rem,7vw,4.7rem)] leading-[0.95] tracking-[-0.055em] text-[#f3f1df] drop-shadow-[0_3px_24px_rgba(10,20,30,.4)]">
          Let the garden
          <br />
          find its rhythm.
        </h1>
      </section>

      <aside className="glass-panel absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] left-1/2 z-10 w-[min(92vw,390px)] -translate-x-1/2 rounded-[1.4rem] px-4 py-3.5 sm:bottom-8 sm:left-8 sm:w-[330px] sm:translate-x-0 sm:px-5 sm:py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="relative grid size-11 shrink-0 place-items-center rounded-2xl border border-fuchsia-100/20 bg-fuchsia-200/10">
              <span aria-hidden="true" className="text-2xl leading-none">❀</span>
              <span className="absolute -bottom-1 -right-1 size-3 rounded-full border-2 border-[#17243a] bg-lime-200" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">Bell flower</p>
              <p className="mt-0.5 truncate text-xs text-slate-300/75">A warm, delicate chime</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-white/7 px-2.5 py-1 text-[11px] tabular-nums text-slate-200/80">
            {plants.length}/{MAX_PLANTS}
          </span>
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
          <p className="text-xs leading-relaxed text-slate-200/75">
            Tap the island to plant
            <span className="hidden sm:inline"> · </span>
            <span className="block sm:inline">each flower finds its own note</span>
          </p>
          <button
            type="button"
            className="ml-3 shrink-0 rounded-full border border-white/10 px-3 py-1.5 text-[11px] text-slate-200/80 transition hover:bg-white/10 sm:hidden"
            onClick={toggleMotion}
            aria-pressed={reducedMotion}
          >
            {reducedMotion ? "Still" : "Motion"}
          </button>
        </div>
        <p
          data-testid="loop-step"
          className="mt-2 text-[10px] tabular-nums tracking-wide text-lime-100/55"
        >
          {currentStep === null ? "Loop waiting" : `Loop step ${currentStep + 1} / 32`}
        </p>
      </aside>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      <div className="pointer-events-none absolute bottom-7 right-8 z-10 hidden text-right sm:block">
        <p className="text-[10px] uppercase tracking-[0.24em] text-slate-300/45">Eight-bar garden loop</p>
        <p className="mt-1 text-xs text-slate-300/65">84 bpm · pentatonic</p>
      </div>
    </main>
  );
}
