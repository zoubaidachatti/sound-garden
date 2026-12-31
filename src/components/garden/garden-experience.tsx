"use client";

import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { startGardenAudio } from "@/lib/garden-audio";
import type { GardenAudioEngine } from "@/lib/garden-audio";
import type { GardenPlaybackMode } from "@/lib/garden-audio";
import { createGarden, getGarden } from "@/lib/api/generated/gardens";
import { GardenSnapshotSchema } from "@/lib/gardens/schema";
import {
  DEFAULT_TEMPO,
  MAX_PLANTS,
  MAX_TEMPO,
  MIN_TEMPO,
  PLANT_SPECIES,
} from "@/lib/garden-music";
import type { PlantSpecies } from "@/lib/garden-music";
import { useGardenStore } from "@/lib/garden-store";
import type { GardenPlant } from "@/lib/garden-store";
import type { GardenVisualRuntime } from "./garden-scene";

const GardenScene = dynamic(
  () => import("./garden-scene").then((module) => module.GardenScene),
  { ssr: false, loading: () => null },
);

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const SEED_DETAILS: Record<
  PlantSpecies,
  { title: string; description: string; glyph: string }
> = {
  bell: { title: "Bell flower", description: "A warm, delicate chime", glyph: "❀" },
  reed: { title: "Reed", description: "A soft, drifting pad", glyph: "⌁" },
  mushroom: { title: "Mushroom", description: "A low, rounded bass note", glyph: "◒" },
  grass: { title: "Grass tuft", description: "A tiny, gentle percussion tap", glyph: "⋰" },
};
const SEED_TINT: Record<PlantSpecies, string> = {
  bell: "border-fuchsia-100/20 bg-fuchsia-200/10",
  reed: "border-teal-100/20 bg-teal-200/10",
  mushroom: "border-rose-100/20 bg-rose-200/10",
  grass: "border-lime-100/20 bg-lime-200/10",
};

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

type GardenExperienceProps = {
  sharedGardenId: string | null;
};

type SharedGardenState = "none" | "loading" | "ready" | "not-found" | "error";

export function GardenExperience({ sharedGardenId }: GardenExperienceProps) {
  const plants = useGardenStore((state) => state.plants);
  const canUndo = useGardenStore((state) => state.canUndo);
  const selectedSpecies = useGardenStore((state) => state.selectedSpecies);
  const selectSpecies = useGardenStore((state) => state.selectSpecies);
  const removePlant = useGardenStore((state) => state.removePlant);
  const undoGarden = useGardenStore((state) => state.undo);
  const clearGarden = useGardenStore((state) => state.clear);
  const loadPlants = useGardenStore((state) => state.loadPlants);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [playbackMode, setPlaybackMode] = useState<GardenPlaybackMode>("fireflies");
  const [announcement, setAnnouncement] = useState("Your garden is ready to grow.");
  const [gardenNotice, setGardenNotice] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState<number | null>(null);
  const [isNight, setIsNight] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(72);
  const [tempo, setTempo] = useState(DEFAULT_TEMPO);
  const [removeMode, setRemoveMode] = useState(false);
  const [showSoundControls, setShowSoundControls] = useState(false);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [sharedGardenState, setSharedGardenState] = useState<SharedGardenState>(
    sharedGardenId ? "loading" : "none",
  );
  const [resolvedSharedGardenId, setResolvedSharedGardenId] = useState<string | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const audioSettings = useRef({ tempo, volume, muted: isMuted });
  const activeSharedGardenState: SharedGardenState = sharedGardenId
    ? resolvedSharedGardenId === sharedGardenId
      ? sharedGardenState
      : "loading"
    : "none";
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
    lastHeardAtMs: 0,
  }), []);

  useEffect(() => () => audioEngine?.dispose(), [audioEngine]);

  useEffect(() => {
    if (!sharedGardenId) return;

    let cancelled = false;

    void getGarden(encodeURIComponent(sharedGardenId))
      .then((response) => {
        if (cancelled) return;
        if (response.status === 404) {
          setResolvedSharedGardenId(sharedGardenId);
          setSharedGardenState("not-found");
          return;
        }
        if (response.status !== 200) {
          setResolvedSharedGardenId(sharedGardenId);
          setSharedGardenState("error");
          return;
        }

        const garden = GardenSnapshotSchema.safeParse(response.data);
        if (!garden.success) {
          setResolvedSharedGardenId(sharedGardenId);
          setSharedGardenState("error");
          return;
        }

        loadPlants(garden.data.plants);
        setTempo(garden.data.tempo);
        audioSettings.current.tempo = garden.data.tempo;
        setResolvedSharedGardenId(sharedGardenId);
        setSharedGardenState("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedSharedGardenId(sharedGardenId);
          setSharedGardenState("error");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [loadPlants, sharedGardenId]);

  const onPlant = useCallback((plant: GardenPlant) => {
    const count = useGardenStore.getState().plants.length;
    const speciesName = SEED_DETAILS[plant.species].title;
    const plantCountLabel = count === 1 ? "1 plant in the garden" : `${count} plants in the garden`;
    setGardenNotice(null);
    setAnnouncement(
      `${speciesName} planted on loop step ${plant.step + 1}. ${plantCountLabel}.`,
    );
  }, []);

  const onGardenFull = useCallback(() => {
    const message = "Your little garden is full. Remove a plant or undo to make room.";
    setGardenNotice(message);
    setAnnouncement(message);
  }, []);

  const undoLastChange = useCallback(() => {
    if (!useGardenStore.getState().canUndo) return;
    undoGarden();
    visualRuntime.activePlantIds.clear();
    setGardenNotice("Undid your last garden change.");
    setAnnouncement("Undid your last garden change.");
  }, [undoGarden, visualRuntime]);

  const onRemovePlant = useCallback((id: string) => {
    const removed = removePlant(id);
    if (!removed) return;
    visualRuntime.activePlantIds.delete(id);
    const message = `${SEED_DETAILS[removed.species].title} removed. Undo to bring it back.`;
    setGardenNotice(message);
    setAnnouncement(message);
  }, [removePlant, visualRuntime]);

  const toggleMute = useCallback(() => {
    const nextMuted = !isMuted;
    audioSettings.current.muted = nextMuted;
    setIsMuted(nextMuted);
    audioEngine?.setMuted(nextMuted);
    if (nextMuted) {
      visualRuntime.activePlantIds.clear();
      setAnnouncement("Garden muted. The rhythm is still moving.");
    } else {
      setAnnouncement("Garden sound is on.");
    }
  }, [audioEngine, isMuted, visualRuntime]);

  const changeTempo = useCallback((nextTempo: number) => {
    audioSettings.current.tempo = nextTempo;
    setTempo(nextTempo);
    audioEngine?.setTempo(nextTempo);
  }, [audioEngine]);

  const changeVolume = useCallback((nextVolume: number) => {
    audioSettings.current.volume = nextVolume;
    setVolume(nextVolume);
    audioEngine?.setVolume(nextVolume);
    if (nextVolume === 0) {
      visualRuntime.activePlantIds.clear();
      setAnnouncement("Garden volume is turned all the way down.");
    }
  }, [audioEngine, visualRuntime]);

  const confirmClear = useCallback(() => {
    clearGarden();
    visualRuntime.activePlantIds.clear();
    setRemoveMode(false);
    setIsClearConfirmOpen(false);
    setGardenNotice("Garden cleared. Undo can bring it all back.");
    setAnnouncement("Garden cleared. Undo can bring it all back.");
  }, [clearGarden, visualRuntime]);

  const saveAndShare = useCallback(async () => {
    if (isSharing || activeSharedGardenState === "loading") return;
    setIsSharing(true);
    setShareError(null);
    setShareUrl(null);
    try {
      const currentPlants = useGardenStore.getState().plants;
      const response = await createGarden({
        tempo: audioSettings.current.tempo,
        plants: currentPlants.map(({ species, x, z }) => ({ species, x, z })),
      });
      if (response.status !== 201) {
        setShareError(
          response.status === 413
            ? "This garden is too large to share."
            : response.status === 429
              ? "Too many gardens have been saved recently. Please wait a moment and try again."
              : "The garden could not be saved. Please try again.",
        );
        return;
      }

      const url = new URL(window.location.href);
      url.searchParams.set("garden", response.data.id);
      const newShareUrl = url.toString();
      setShareUrl(newShareUrl);
      try {
        await navigator.clipboard.writeText(newShareUrl);
        setGardenNotice(
          sharedGardenId
            ? "A new copy was saved and its link copied. The original shared garden is unchanged."
            : "Garden link copied. Anyone with the link can visit this soundscape.",
        );
      } catch {
        setShareError("Garden saved, but clipboard access was blocked. Copy the link below.");
      }
    } catch {
      setShareError("Couldn't save the garden. Check your connection and try again.");
    } finally {
      setIsSharing(false);
    }
  }, [isSharing, sharedGardenId, activeSharedGardenState]);

  const toggleRemoveMode = useCallback(() => {
    const nextRemoveMode = !removeMode;
    setRemoveMode(nextRemoveMode);
    setGardenNotice(
      nextRemoveMode
        ? "Tap a plant to remove it. Tap Remove again to return to planting."
        : null,
    );
  }, [removeMode]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement
        && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undoLastChange();
      } else if (
        !event.metaKey
        && !event.ctrlKey
        && !event.altKey
        && event.key.toLowerCase() === "m"
      ) {
        toggleMute();
      } else if (event.key === "Escape" && isClearConfirmOpen) {
        setIsClearConfirmOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isClearConfirmOpen, toggleMute, undoLastChange]);

  const onPlaybackStep = useCallback((
    step: number,
    plantIds: readonly string[],
    species: readonly PlantSpecies[],
  ) => {
    setCurrentStep(step);
    if (plantIds.length > 0) {
      const playedNames = species.map((item) => SEED_DETAILS[item].title);
      const location = playbackMode === "loop" ? "loop step" : "beat";
      setAnnouncement(`${playedNames.join(" and ")} played on ${location} ${step + 1}.`);
    }
  }, [playbackMode]);

  const onFireflyLand = useCallback((plantId: string) => {
    if (!isPlaying || playbackMode !== "fireflies") return;
    audioEngine?.queueLanding(plantId);
  }, [audioEngine, isPlaying, playbackMode]);

  const onSwarmGuided = useCallback(() => {
    setGardenNotice("The fireflies are following your hand. Guide them to a plant.");
    setAnnouncement("The fireflies are following your hand.");
  }, []);

  const togglePlaybackMode = useCallback(() => {
    const nextMode = playbackMode === "fireflies" ? "loop" : "fireflies";
    setPlaybackMode(nextMode);
    audioEngine?.setPlaybackMode(nextMode);
    visualRuntime.activePlantIds.clear();
    setGardenNotice(
      nextMode === "loop"
        ? "Classic loop mode: plants play on their assigned beats."
        : "Firefly mode: guide the swarm or let it visit your plants.",
    );
    setAnnouncement(
      nextMode === "loop"
        ? "Classic loop mode."
        : "Firefly mode. The swarm is ready to wander.",
    );
  }, [audioEngine, playbackMode, visualRuntime]);

  const enterGarden = useCallback(async () => {
    if (isPlaying || isStarting) return;
    setIsStarting(true);
    try {
      const engine = await startGardenAudio({
        readPlants: () => useGardenStore.getState().plants,
        mood: isNight ? "night" : "day",
        tempo,
        volume,
        muted: isMuted,
        playbackMode,
        onDraw: ({ step, plantIds, species }) => {
          visualRuntime.step = step;
          visualRuntime.lastHeardAtMs = performance.now();
          visualRuntime.activePlantIds.clear();
          plantIds.forEach((id) => visualRuntime.activePlantIds.add(id));
          onPlaybackStep(step, plantIds, species);
        },
      });
      engine.setTempo(audioSettings.current.tempo);
      engine.setVolume(audioSettings.current.volume);
      engine.setMuted(audioSettings.current.muted);
      setAudioEngine(engine);
      setIsPlaying(true);
    } catch (error) {
      console.error("Could not start garden audio.", error);
      setAnnouncement("Audio could not start. Check your browser sound settings and try again.");
    } finally {
      setIsStarting(false);
    }
  }, [
    isMuted,
    isNight,
    isPlaying,
    isStarting,
    onPlaybackStep,
    playbackMode,
    tempo,
    visualRuntime,
    volume,
  ]);

  const toggleMotion = useCallback(() => {
    setMotionOverride(!reducedMotion);
  }, [reducedMotion]);

  const toggleDayNight = useCallback(() => {
    const nextIsNight = !isNight;
    setIsNight(nextIsNight);
    audioEngine?.setMood(nextIsNight ? "night" : "day");
  }, [audioEngine, isNight]);

  const selectedSeed = SEED_DETAILS[selectedSpecies];

  return (
    <main
      className="relative isolate h-[100dvh] min-h-[560px] w-full overflow-hidden transition-colors duration-1000"
      style={{
        background: isNight
          ? "radial-gradient(ellipse at 50% 42%, rgba(73,108,135,.34), transparent 43%), radial-gradient(ellipse at 48% 78%, rgba(87,93,131,.22), transparent 39%), linear-gradient(160deg,#182840 0%,#111a30 53%,#201e39 100%)"
          : "radial-gradient(ellipse at 50% 38%, rgba(237,213,172,.35), transparent 46%), radial-gradient(ellipse at 48% 78%, rgba(123,154,149,.22), transparent 42%), linear-gradient(160deg,#455e6c 0%,#60736f 53%,#9c887b 100%)",
      }}
    >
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
        onGardenFull={onGardenFull}
        onRemove={onRemovePlant}
        reducedMotion={reducedMotion}
        isNight={isNight}
        tempo={tempo}
        removeMode={removeMode}
        isInteractionDisabled={activeSharedGardenState === "loading"}
        playbackMode={playbackMode}
        onFireflyLand={onFireflyLand}
        onSwarmGuided={onSwarmGuided}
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
            onClick={toggleDayNight}
            aria-label={isNight ? "Switch to daylight" : "Switch to night"}
            title={isNight ? "Switch to daylight" : "Switch to night"}
            className="grid size-9 place-items-center rounded-full border border-white/15 bg-slate-950/25 text-base text-[#f4ddbc] transition hover:bg-white/10"
          >
            <span aria-hidden="true">{isNight ? "☼" : "☾"}</span>
          </button>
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
            disabled={isStarting || activeSharedGardenState === "loading"}
            aria-label={
              isPlaying
                ? "Garden is playing"
                : activeSharedGardenState === "ready"
                  ? "Tap to hear the shared garden"
                  : "Enter the garden"
            }
            className="rounded-full border border-lime-100/30 bg-lime-100 px-4 py-2.5 text-xs font-semibold tracking-wide text-slate-900 shadow-[0_8px_28px_rgba(181,227,174,.22)] transition hover:bg-white disabled:cursor-wait disabled:opacity-70 sm:px-5 sm:text-sm"
          >
            {isStarting
              ? "Waking up..."
              : isPlaying
                ? "♪ Garden is playing"
                : activeSharedGardenState === "ready"
                  ? "Tap to hear"
                  : activeSharedGardenState === "loading"
                    ? "Loading garden..."
                    : "Enter the garden"}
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
        <div className="pointer-events-auto absolute bottom-full left-0 right-0 mb-2">
          <div
            id="garden-sound-controls"
            className={`glass-panel mb-2 grid-cols-2 gap-3 rounded-2xl px-3 py-2.5 ${
              showSoundControls ? "grid" : "hidden"
            }`}
          >
            <label className="min-w-0 text-[11px] text-slate-200/80">
              <span className="mb-1 flex justify-between gap-2">
                <span>Volume</span>
                <output>{volume}%</output>
              </span>
              <input
                type="range"
                aria-label="Garden volume"
                min="0"
                max="100"
                step="1"
                value={volume}
                onChange={(event) => changeVolume(Number(event.currentTarget.value))}
                className="w-full accent-lime-200"
              />
            </label>
            <label className="min-w-0 text-[11px] text-slate-200/80">
              <span className="mb-1 flex justify-between gap-2">
                <span>Tempo</span>
                <output>{tempo} BPM</output>
              </span>
              <input
                type="range"
                aria-label="Garden tempo"
                min={MIN_TEMPO}
                max={MAX_TEMPO}
                step="1"
                value={tempo}
                onChange={(event) => changeTempo(Number(event.currentTarget.value))}
                className="w-full accent-lime-200"
              />
            </label>
            <p className="col-span-2 text-[10px] text-slate-300/60">
              Shortcuts: Ctrl/⌘ Z undo · M mute
            </p>
          </div>
          <div
            className="glass-panel flex items-center justify-between gap-1 rounded-2xl p-1.5"
            role="group"
            aria-label="Garden controls"
          >
            <button
              type="button"
              onClick={undoLastChange}
              disabled={!canUndo}
              aria-label="Undo last change (Control or Command+Z)"
              aria-keyshortcuts="Control+Z Meta+Z"
              title="Undo last change · Ctrl/⌘ Z"
              className="min-h-9 flex-1 rounded-xl px-1.5 text-[11px] text-slate-200/85 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
            >
              ↶ Undo
            </button>
            <button
              type="button"
              onClick={toggleRemoveMode}
              aria-pressed={removeMode}
              aria-label={removeMode ? "Stop removing plants" : "Remove a plant"}
              title={removeMode ? "Return to planting" : "Tap a plant to remove it"}
              className={`min-h-9 flex-1 rounded-xl px-1.5 text-[11px] transition ${
                removeMode
                  ? "bg-rose-200/20 text-rose-100"
                  : "text-slate-200/85 hover:bg-white/10"
              }`}
            >
              {removeMode ? "Done" : "Remove"}
            </button>
            <button
              type="button"
              onClick={() => setIsClearConfirmOpen(true)}
              disabled={plants.length === 0}
              aria-label="Clear garden"
              title="Clear garden"
              className="min-h-9 flex-1 rounded-xl px-1.5 text-[11px] text-slate-200/85 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={isMuted}
              aria-label={isMuted ? "Unmute garden (M)" : "Mute garden (M)"}
              aria-keyshortcuts="M"
              title={isMuted ? "Unmute garden · M" : "Mute garden · M"}
              className={`min-h-9 flex-1 rounded-xl px-1.5 text-[11px] transition ${
                isMuted ? "bg-white/15 text-white" : "text-slate-200/85 hover:bg-white/10"
              }`}
            >
              {isMuted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={() => setShowSoundControls((open) => !open)}
              aria-expanded={showSoundControls}
              aria-controls="garden-sound-controls"
              aria-label={showSoundControls ? "Hide sound controls" : "Show sound controls"}
              title="Volume and tempo"
              className="min-h-9 flex-1 rounded-xl px-1.5 text-[11px] text-slate-200/85 transition hover:bg-white/10"
            >
              Tune
            </button>
            <button
              type="button"
              onClick={saveAndShare}
              disabled={isSharing || activeSharedGardenState === "loading"}
              aria-label="Save and copy garden link"
              title={activeSharedGardenState === "ready" ? "Save edits as a new shared copy" : "Share garden"}
              className="min-h-9 flex-1 rounded-xl px-1 text-[10px] text-slate-200/85 transition hover:bg-white/10 disabled:cursor-wait disabled:opacity-45"
            >
              {isSharing ? "Saving…" : "Share"}
            </button>
          </div>
        </div>
        <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="Choose a seed">
          {PLANT_SPECIES.map((species) => {
            const { title: label, glyph } = SEED_DETAILS[species];
            const isSelected = selectedSpecies === species;
            return (
              <button
                key={species}
                type="button"
                onClick={() => selectSpecies(species)}
                aria-label={`Select ${label} seed`}
                aria-pressed={isSelected}
                className={`flex min-h-9 items-center justify-center gap-2 rounded-xl border px-2 text-xs transition ${
                  isSelected
                    ? "border-lime-100/35 bg-lime-100/10 text-lime-50"
                    : "border-white/8 bg-white/[0.025] text-slate-300/70 hover:bg-white/[0.07]"
                }`}
              >
                <span aria-hidden="true" className="text-sm">{glyph}</span>
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`relative grid size-11 shrink-0 place-items-center rounded-2xl border ${SEED_TINT[selectedSpecies]}`}>
              <span aria-hidden="true" className="text-2xl leading-none">{selectedSeed.glyph}</span>
              <span className="absolute -bottom-1 -right-1 size-3 rounded-full border-2 border-[#17243a] bg-lime-200" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">{selectedSeed.title}</p>
              <p className="mt-0.5 truncate text-xs text-slate-300/75">{selectedSeed.description}</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-white/7 px-2.5 py-1 text-[11px] tabular-nums text-slate-200/80">
            {plants.length}/{MAX_PLANTS}
          </span>
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
          <p className="text-xs leading-relaxed text-slate-200/75">
            {removeMode ? "Tap a plant to remove it" : "Tap the island to plant"}
            <span className="hidden sm:inline"> · </span>
            <span className="block sm:inline">
              {removeMode ? "undo is always available" : "each seed finds its own note"}
            </span>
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
        <div className="mt-2 flex items-center justify-between gap-2">
          <p
            data-testid="loop-step"
            className="text-[10px] tabular-nums tracking-wide text-lime-100/55"
          >
            {currentStep === null ? "Loop waiting" : `Loop step ${currentStep + 1} / 32`}
          </p>
          <button
            type="button"
            onClick={togglePlaybackMode}
            aria-pressed={playbackMode === "loop"}
            aria-label={playbackMode === "fireflies" ? "Use classic loop" : "Use firefly swarm"}
            title={playbackMode === "fireflies" ? "Compare the original loop" : "Return to wandering fireflies"}
            className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-slate-200/75 transition hover:bg-white/10"
          >
            {playbackMode === "fireflies" ? "Classic loop" : "Fireflies"}
          </button>
        </div>
        {activeSharedGardenState === "loading" && (
          <p role="status" className="mt-2 text-xs text-slate-200/75">
            Loading your shared garden…
          </p>
        )}
        {activeSharedGardenState === "not-found" && (
          <p role="alert" className="mt-2 text-xs text-rose-100/90">
            That shared garden couldn’t be found. You can grow and share a new one here.
          </p>
        )}
        {activeSharedGardenState === "error" && (
          <p role="alert" className="mt-2 text-xs text-rose-100/90">
            We couldn’t load this garden. Check your connection and try again.
          </p>
        )}
        {activeSharedGardenState === "ready" && (
          <p role="status" className="mt-2 text-xs text-lime-50/80">
            Shared garden loaded. Tap “Tap to hear” when you’re ready; edits are shared as a new copy.
          </p>
        )}
        {shareUrl && (
          <label className="mt-2 block text-[11px] text-slate-200/75">
            Share link
            <input
              type="url"
              readOnly
              value={shareUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-slate-950/30 px-2 text-xs text-slate-100"
            />
          </label>
        )}
        {shareError && (
          <p role="alert" className="mt-2 text-xs leading-relaxed text-rose-100/90">
            {shareError}
          </p>
        )}
        {gardenNotice && (
          <p
            role="status"
            className="mt-2 rounded-xl border border-lime-100/10 bg-slate-950/25 px-3 py-2 text-xs leading-relaxed text-lime-50/90"
          >
            {gardenNotice}
          </p>
        )}
      </aside>

      {isClearConfirmOpen && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-slate-950/55 px-5 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-garden-title"
            className="glass-panel w-full max-w-sm rounded-3xl p-5"
          >
            <h2 id="clear-garden-title" className="font-serif text-xl text-white">
              Let the garden rest?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-200/75">
              This clears all {plants.length} plants. You can undo it afterward.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setIsClearConfirmOpen(false)}
                className="rounded-full border border-white/15 px-4 py-2 text-sm text-slate-100/80 transition hover:bg-white/10"
              >
                Keep garden
              </button>
              <button
                type="button"
                onClick={confirmClear}
                className="rounded-full bg-rose-200/90 px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-rose-100"
              >
                Clear it
              </button>
            </div>
          </section>
        </div>
      )}

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      <div className="pointer-events-none absolute bottom-7 right-8 z-10 hidden text-right sm:block">
        <p className="text-[10px] uppercase tracking-[0.24em] text-slate-300/45">
          {isNight ? "Dusk garden" : "Daylight garden"}
        </p>
        <p className="mt-1 text-xs text-slate-300/65">Eight bars · {tempo} bpm · pentatonic</p>
      </div>
    </main>
  );
}
