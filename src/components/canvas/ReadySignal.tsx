"use client";

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { useExperience } from "@/store/experience";

/**
 * Flags the scene ready only after every program is compiled for both render paths
 * (<Precompile/>, async; the clock doesn't advance R3F until it is done) AND a few full frames,
 * post-processing included, have actually been presented. All of it happens under the loader.
 */
export function ReadySignal({ frames = 6 }: { frames?: number }) {
  const count = useRef(0);
  useFrame(() => {
    if (count.current > frames) return;
    count.current++;
    if (count.current === frames) {
      useExperience.getState().setSceneReady();
      useExperience.getState().setCanvasReady(); // lifts the static fallback after a rebuild
    }
  });
  return null;
}
