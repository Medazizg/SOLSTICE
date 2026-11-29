"use client";

/**
 * Loader: the scene renders underneath from frame one, fully hidden. It dismisses only when BOTH
 *   · drei's useProgress is at 100 and idle (every tracked asset loaded), and
 *   · <Preload all /> has compiled every program and uploaded every texture (it runs
 *     synchronously on mount; ReadySignal then waits for real frames, post included, before
 *     flagging sceneReady),
 * plus webfonts. The displayed line only reaches 100 when all of that is true. Then the veil fades
 * over 900 ms while CameraRig pushes in from further back over 2.5 s. Zero pop-in.
 */
import { useProgress } from "@react-three/drei";
import gsap from "gsap";
import * as easing from "maath/easing";
import { useEffect, useRef, useState } from "react";
import { onFrame } from "@/lib/clock";
import { DUR, EASE_UI, dur } from "@/lib/motion";
import { useExperience } from "@/store/experience";

export function Loader() {
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const pct = useRef<HTMLSpanElement>(null);
  const [gone, setGone] = useState(false);
  const fontsReady = useRef(false);
  const assets = useProgress();
  const assetsRef = useRef(assets);
  assetsRef.current = assets;

  useEffect(() => {
    document.fonts.ready.then(() => {
      fontsReady.current = true;
    });
  }, []);

  useEffect(() => {
    const shown = { v: 0 };
    let dismissing = false;

    const off = onFrame((_, deltaMs) => {
      const { sceneReady: ready3d, webgl } = useExperience.getState();
      // No WebGL / lost under the veil: the static fallback is the scene, so don't wait for it.
      const sceneReady = ready3d || webgl !== "ok";
      const a = assetsRef.current;
      const assetsDone = a.total === 0 || (a.progress >= 100 && !a.active);
      const assetPct = a.total === 0 ? (sceneReady ? 100 : 60) : a.progress;
      // Weighted target; the scene-ready step is the only path to 100.
      const target = Math.min(
        (fontsReady.current ? 20 : 4) + assetPct * 0.3 + (sceneReady ? 50 : 0),
        sceneReady && fontsReady.current && assetsDone ? 100 : 92,
      );
      easing.damp(shown, "v", target, 0.35, deltaMs / 1000);
      if (target === 100 && shown.v > 99.6) shown.v = 100;
      const p = Math.floor(shown.v);
      if (pct.current) pct.current.textContent = String(p).padStart(3, "0");
      if (bar.current) bar.current.style.transform = `scaleX(${shown.v / 100})`;

      if (p === 100 && !dismissing) {
        dismissing = true;
        const tl = gsap.timeline({ delay: dur(0.25) });
        tl.add(() => useExperience.getState().setLoaderDone()); // camera intro starts under the veil
        tl.to(root.current, { opacity: 0, duration: dur(DUR.loaderFade), ease: EASE_UI });
        tl.to(root.current?.querySelector("[data-lift]") ?? {}, { y: -24, duration: dur(DUR.loaderFade), ease: EASE_UI }, "<");
        tl.add(() => {
          off();
          document.documentElement.classList.add("has-cursor");
          setGone(true);
        });
      }
    });
    return () => off();
  }, []);

  if (gone) return null;

  return (
    <div
      ref={root}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-ink"
      role="progressbar"
      aria-label="Loading Solstice Residences"
    >
      <div data-lift className="flex w-[min(320px,80vw)] flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-2">
          <span className="font-display text-4xl font-light tracking-[0.32em] text-bone desk:text-5xl">SOLSTICE</span>
          <span className="label text-mist">Residences</span>
        </div>
        <div className="relative h-px w-full overflow-hidden bg-bone/10">
          <div ref={bar} className="absolute inset-0 origin-left bg-brass" style={{ transform: "scaleX(0)" }} />
        </div>
        <div className="flex w-full justify-between">
          <span className="label text-mist">Composing the view</span>
          <span ref={pct} className="label tabular-nums text-bone">
            000
          </span>
        </div>
      </div>
    </div>
  );
}
