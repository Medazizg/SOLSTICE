"use client";

import gsap from "gsap";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { adjacentUnit, getUnit, LINES, unitId } from "@/data/units";
import { getLenis, startClock, stopClock } from "@/lib/clock";
import { DEBUG } from "@/lib/debug";
import { onMediaChange } from "@/lib/device";
import { setReducedMotion } from "@/lib/motion";
import { orbit } from "@/lib/planOrbit";
import { look, touchLook } from "@/lib/roomLook";
import { bridge } from "@/lib/bridge";
import { loadRoomView } from "@/lib/roomTextures";
import { initSound, playClick, playWoosh } from "@/lib/sound";
import { useExperience } from "@/store/experience";
import { AvailabilityPanel } from "./ui/AvailabilityPanel";
import { Cursor } from "./ui/Cursor";
import { DebugHud } from "./ui/DebugHud";
import { DetailPanel } from "./ui/DetailPanel";
import { HeroCopy } from "./ui/HeroCopy";
import { HoverCard } from "./ui/HoverCard";
import { LevelGauge } from "./ui/LevelGauge";
import { Loader } from "./ui/Loader";
import { Nav } from "./ui/Nav";
import { PlanPanel } from "./ui/PlanPanel";
import { RoomChrome, stepRoom } from "./ui/RoomChrome";
import { RoomHotspots } from "./ui/RoomHotspots";
import { RoomLabels } from "./ui/RoomLabels";
import { StaticFallback } from "./ui/StaticFallback";

// WebGL is client-only; the loader covers the canvas until it is genuinely ready.
const Stage = dynamic(() => import("./canvas/Stage"), { ssr: false });

/**
 * True once the browser has presented its first frame. The WebGL chunk (three, R3F, postprocessing:
 * ~320 KB) is requested only then. Otherwise, on a fast connection it arrives before the first
 * paint, and parsing it delays the server-rendered headline (the LCP element) behind ~1 s of
 * script work on a mid-range phone. The cost is one or two frames before the 3D starts loading,
 * which happens under the loader anyway.
 */
function useAfterFirstPaint(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    // rAF runs just before a frame is painted; the nested one runs after that frame was presented.
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setPainted(true));
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return painted;
}

export function Experience() {
  const painted = useAfterFirstPaint();
  const stage = useRef<HTMLDivElement>(null);

  // data-view on the stage lets CSS restyle the chrome per rendered scene (plan = high key).
  useEffect(
    () =>
      useExperience.subscribe(
        (s) => s.viewScene,
        (v) => {
          if (stage.current) stage.current.dataset.view = v;
        },
        { fireImmediately: true },
      ),
    [],
  );

  // Dev-only handle for debugging the machine from the console: window.__xp.getState()
  useEffect(() => {
    if (DEBUG) {
      const w = window as unknown as { __xp: typeof useExperience; __gsap: typeof gsap };
      w.__xp = useExperience;
      w.__gsap = gsap; // slow-mo timeline checks: __gsap.globalTimeline.timeScale(0.1)
    }
  }, []);

  // Sound (muted by default): click on unit selection, woosh on room entry.
  useEffect(() => {
    const stop = initSound();
    const unsubUnit = useExperience.subscribe(
      (s) => s.selectedId,
      (id) => {
        if (id) playClick();
      },
    );
    const unsubRoom = useExperience.subscribe(
      (s) => (s.mode === "room" ? s.roomId : null),
      (id) => {
        if (id) playWoosh();
      },
    );
    return () => {
      stop();
      unsubUnit();
      unsubRoom();
    };
  }, []);

  // Boot the single clock (GSAP ticker → Lenis → R3F).
  useEffect(() => {
    const lenis = startClock();
    lenis.stop(); // no scrolling under the loader
    return () => stopClock();
  }, []);

  // prefers-reduced-motion → 0.01s durations everywhere; no auto-rotate, Ken Burns, idle drift or smooth scroll.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      setReducedMotion(mq.matches);
      useExperience.getState().setReducedMotion(mq.matches);
      // Smoothed wheel scrolling is motion too: native, immediate scroll under reduced motion.
      const l = getLenis();
      if (l) l.options.smoothWheel = !mq.matches;
    };
    apply();
    return onMediaChange(mq, apply);
  }, []);

  // Scroll is a hero-only affordance; lock it in every other state.
  useEffect(
    () =>
      useExperience.subscribe(
        (s) => [s.mode, s.loaderDone] as const,
        ([mode, done]) => {
          const l = getLenis();
          if (!l) return;
          if (done && mode === "hero") l.start();
          else l.stop();
        },
        { equalityFn: (a, b) => a[0] === b[0] && a[1] === b[1] },
      ),
    [],
  );

  // Plan: warm a room's image the moment it is hovered or focused; the 1.4 s fly-in covers the
  // rest. (In a room, RoomStage keeps both neighbours preloaded.)
  useEffect(
    () =>
      useExperience.subscribe(
        (s) => (s.mode === "plan" ? (s.hoveredRoomId ?? s.focusedRoomId) : null),
        (id) => {
          if (id) void loadRoomView(useExperience.getState().selectedId, id).catch(() => undefined);
        },
      ),
    [],
  );

  // Deep link: /?unit=unit_L19_A (from /availability or a shared URL) flies there after the intro.
  useEffect(
    () =>
      useExperience.subscribe(
        (s) => s.loaderDone,
        (done) => {
          if (!done) return;
          const id = new URLSearchParams(window.location.search).get("unit");
          if (id && getUnit(id)) window.setTimeout(() => useExperience.getState().send({ type: "SELECT_UNIT", id }), 1200);
        },
      ),
    [],
  );

  // Keep the URL shareable: ?unit= follows the selection (replaceState — no history spam).
  useEffect(
    () =>
      useExperience.subscribe(
        (s) => s.selectedId,
        (id) => {
          const url = new URL(window.location.href);
          if (id) url.searchParams.set("unit", id);
          else url.searchParams.delete("unit");
          window.history.replaceState(window.history.state, "", url);
        },
      ),
    [],
  );

  // The custom cursor hides the system cursor via <html class="has-cursor">; never leak it.
  useEffect(() => () => document.documentElement.classList.remove("has-cursor"), []);

  // Keyboard: Esc = back · façade: ↑/↓ = floor, ←/→ = line · plan: ←/→ = orbit · room: ←/→ = room.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useExperience.getState();
      if (!s.loaderDone) return;
      if (e.key === "Escape" && s.availabilityOpen) {
        s.setAvailabilityOpen(false); // the drawer is the top layer: it closes first
        return;
      }
      if (e.key === "Escape") {
        // Plan: first Esc releases a focused room, the next one goes back to the façade.
        if (s.mode === "plan" && s.focusedRoomId) s.setFocusedRoom(null);
        else s.send({ type: "BACK" });
        return;
      }
      if (s.mode === "room" && s.viewScene === "room" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        if (e.shiftKey && bridge.roomType === "pano") {
          // Shift + ← / →: turn inside a pano (keyboard counterpart of drag).
          touchLook();
          look.yawVel += e.key === "ArrowLeft" ? -1.6 : 1.6;
        } else {
          stepRoom(e.key === "ArrowLeft" ? -1 : 1); // ← / →: previous / next room
        }
        return;
      }
      if (s.mode === "plan" && s.viewScene === "plan" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        orbit.yawVel += e.key === "ArrowLeft" ? 2.4 : -2.4; // a flick — inertia does the rest
        return;
      }
      if (s.mode !== "facade" || !s.selectedId) return;
      const u = getUnit(s.selectedId);
      if (!u) return;
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const next = adjacentUnit(u.id, e.key === "ArrowUp" ? 1 : -1);
        if (next) s.send({ type: "SELECT_UNIT", id: next.id });
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const i = LINES.indexOf(u.line);
        const line = LINES[(i + (e.key === "ArrowRight" ? 1 : LINES.length - 1)) % LINES.length] ?? u.line;
        s.send({ type: "SELECT_UNIT", id: unitId(u.floor, line) });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="relative">
      {/* Fixed stage: canvas + UI overlay. Document scroll (Lenis) only drives the hero camera. */}
      <div ref={stage} data-view="tower" className="fixed inset-0 overflow-hidden bg-ink">
        {/* The plan's background: the canvas clears to transparent there (0 draw calls). Opaque
            views (tower, rooms) simply cover it. */}
        <div className="plan-backdrop" aria-hidden />
        {painted && <Stage />}
        <StaticFallback />
        {/* Warm dusk vignette over the canvas (static, compositor-only). Grain lives in .grain below. */}
        <div className="vignette-warm" aria-hidden />
        {/* Legibility scrims (static gradients). The plan swaps the ink for a soft mauve (globals.css). */}
        <div className="scrim-top pointer-events-none absolute inset-x-0 top-0 h-40" />
        <div className="scrim-bottom pointer-events-none absolute inset-x-0 bottom-0 h-64" />

        <div className="pointer-events-none absolute inset-0">
          <Nav />
          <HeroCopy />
          <LevelGauge />
          <DetailPanel />
          <RoomLabels />
          <PlanPanel />
          <AvailabilityPanel />
          <RoomHotspots />
          <RoomChrome />
          <HoverCard />
        </div>
      </div>

      {/* Scroll runway for the hero descent. */}
      <div aria-hidden className="h-[260vh]" />

      {/* UI chrome: 3% animated grain, 1px hairline frame. Both pointer-events: none. */}
      <div className="grain" aria-hidden />
      <div className="hairline" aria-hidden />
      <Cursor />
      <Loader />
      <DebugHud />
    </main>
  );
}
