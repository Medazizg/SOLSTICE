"use client";

import { Canvas } from "@react-three/fiber";
import { Component, type ReactNode, useLayoutEffect, useState } from "react";
import * as THREE from "three";
import { bridge } from "@/lib/bridge";
import { DEBUG } from "@/lib/debug";
import { probeDevice } from "@/lib/device";
import { pinnedTier, storeQuality } from "@/lib/quality";
import { useExperience } from "@/store/experience";
import { Scene } from "./Scene";

/** Click on empty space: tower → clear hover; plan → clear room focus (unless it was a drag). */
function onMissed() {
  const s = useExperience.getState();
  if (s.viewScene === "plan") {
    if (bridge.planDragPx > 6) return;
    s.setFocusedRoom(null);
    s.setHoveredRoom(null);
  } else {
    s.setHovered(null);
  }
}

/** Renderer creation can throw (blocklisted GPU, context limit, privacy mode): fall back, don't crash. */
class WebGLBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(err: unknown) {
    console.warn("[webgl] the 3D view could not start — showing the static fallback", err);
    useExperience.getState().setWebgl("unavailable");
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * A lost context (memory pressure, backgrounded tab, GPU reset; frequent in in-app browsers):
 * keep the page alive, show the static fallback, and rebuild a fresh canvas once the browser
 * hands the context back.
 */
function watchContext(canvas: HTMLCanvasElement): void {
  // A replaced canvas loses its context on purpose when React disposes it: not our problem.
  const key = useExperience.getState().canvasKey;
  const current = () => useExperience.getState().canvasKey === key;
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      if (!current()) return;
      e.preventDefault(); // tells the browser we can restore
      console.warn("[webgl] context lost");
      useExperience.getState().setWebgl("lost");
    },
    false,
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      if (!current()) return;
      console.info("[webgl] context restored — rebuilding the scene");
      useExperience.getState().rebuildCanvas();
    },
    false,
  );
}

export default function Stage() {
  const dpr = useExperience((s) => s.dpr);
  const canvasKey = useExperience((s) => s.canvasKey);
  const [ready, setReady] = useState(false);
  const [webgl, setWebglOk] = useState(true);

  // Probe BEFORE the canvas exists, so frame one has the right DPR and the right assets are fetched.
  useLayoutEffect(() => {
    const profile = probeDevice();
    const s = useExperience.getState();
    // Always HIGH, pinned: the runtime monitor never steps it down. `?tier=` still overrides
    // (testing only). A choice saved by the old quality toggle is discarded.
    storeQuality(null);
    const manual = pinnedTier() ?? "high";
    s.setAutoQuality("high");
    s.setQuality(manual, true);
    if (DEBUG) console.info(`[quality] pinned → ${manual} (device probe suggested ${profile.tier}: ${profile.reason}) · gpu "${profile.gpu}"${profile.inApp ? ` · in-app: ${profile.inApp}` : ""}`);
    if (!profile.webgl) {
      s.setWebgl("unavailable");
      setWebglOk(false);
    }
    setReady(true);
  }, []);

  if (!ready || !webgl) return null;

  return (
    <WebGLBoundary key={canvasKey}>
      <Canvas
        key={canvasKey}
        // One rAF for the whole app: R3F never schedules its own frames (see lib/clock.ts).
        frameloop="never"
        dpr={dpr}
        camera={{ fov: 30, near: 1, far: 6000, position: [0, 80, 420] }}
        // MSAA happens inside the composer; native AA on the default framebuffer would be wasted.
        // No failIfMajorPerformanceCaveat: a slow GPU still beats the static fallback.
        // alpha: the plan clears to transparent so the CSS gradient behind it is its background
        // (Lighting switches the clear alpha per view; the tower stays opaque ink).
        gl={{ antialias: false, alpha: true, stencil: false, powerPreference: "high-performance" }}
        onCreated={({ gl, scene }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping; // composer moves this into its ToneMapping pass
          gl.toneMappingExposure = 1.1; // still read by the ACES effect shader; Lighting sets it per view
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.setClearColor("#0A0C10", 1);
          watchContext(gl.domElement);
          if (DEBUG) Object.assign(window, { __gl: gl, __scene: scene });
          useExperience.getState().setWebgl("ok");
        }}
        // No real-time shadows anywhere: the plan uses ContactShadows + AO decals.
        shadows={false}
        onPointerMissed={onMissed}
        style={{ position: "absolute", inset: 0 }}
      >
        <Scene />
      </Canvas>
    </WebGLBoundary>
  );
}
