"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Suspense, lazy, useMemo } from "react";
import { towerGlbUrl } from "@/lib/towerSource";
import { LADDER } from "@/lib/quality";
import { useExperience } from "@/store/experience";
import { Backplate } from "./Backplate";
import { CameraRig } from "./CameraRig";
import { ClockBridge } from "./ClockBridge";
import { DirectRender } from "./DirectRender";
import { Effects } from "./Effects";
import { HitLayer } from "./HitLayer";
import { Lighting } from "./Lighting";
import { PerfOverlay } from "./PerfOverlay";
import { PerfProbe } from "./PerfProbe";
import { Precompile } from "./Precompile";
import { Projector } from "./Projector";
import { ReadySignal } from "./ReadySignal";
import { Crossfade } from "./Crossfade";
import { PlanControls } from "./plan/PlanControls";
import { PlanProjector } from "./plan/PlanProjector";
import { RoomControls } from "./room/RoomControls";
import { RoomStage } from "./room/RoomStage";
import { Tower } from "./tower/Tower";
import { TowerControls } from "./tower/TowerControls";
import { TowerGLB } from "./tower/TowerGLB";
import { ViewGroup } from "./ViewGroup";

// The dollhouse is its own chunk, fetched on first intent / navigation (lib/planAssets).
const PlanStage = lazy(() => import("./plan/PlanStage").then((m) => ({ default: m.PlanStage })));

export function Scene() {
  const quality = useExperience((s) => s.quality);
  const planRequested = useExperience((s) => s.planRequested);
  // Tower GLB variant follows the tier at load time (1024 px textures on LOW / MEDIUM).
  const glbUrl = useMemo(() => towerGlbUrl(quality), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Walk the tier ladder one rung at a time: never above what the device probe chose, and not
  // at all while the tier is pinned (?tier= or the quality toggle).
  const step = (dir: 1 | -1) => {
    const { quality: q0, autoQuality, setQuality } = useExperience.getState();
    const cap = LADDER.indexOf(autoQuality);
    const i = Math.max(0, Math.min(cap, LADDER.indexOf(q0) + dir));
    const q = LADDER[i] ?? "medium";
    if (q !== q0) setQuality(q);
  };

  return (
    <>
      <ClockBridge />
      {/* Degrade resolution before we ever drop a frame. */}
      <PerformanceMonitor
        bounds={(refresh) => (refresh > 90 ? [60, 100] : [48, 58])}
        flipflops={4}
        onIncline={() => step(1)}
        onDecline={() => step(-1)}
        onFallback={() => useExperience.getState().setQuality("low")}
      />
      <CameraRig />
      <Suspense fallback={null}>
        <Lighting />
        <ViewGroup when="tower">
          <Backplate />
          {glbUrl ? <TowerGLB src={glbUrl} /> : <Tower />}
          <HitLayer />
        </ViewGroup>
        {/* Lazy: mounted on first intent; its own Suspense so loading it never blanks the tower. */}
        {planRequested && (
          <Suspense fallback={null}>
            <ViewGroup when="plan">
              <PlanStage />
            </ViewGroup>
          </Suspense>
        )}
        <Projector />
        <TowerControls />
        <PlanControls />
        <PlanProjector />
        {/* Room views render in their own pass (priority 1.5), outside the post stack. */}
        <RoomStage />
        <RoomControls />
        <Effects />
        <DirectRender />
        <Crossfade />
        <Precompile />
        <ReadySignal />
      </Suspense>
      <PerfProbe />
      <PerfOverlay />
    </>
  );
}
