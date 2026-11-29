"use client";

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { bridge } from "@/lib/bridge";
import { onFrame } from "@/lib/clock";

/**
 * R3F runs frameloop="never"; the shared ticker advances it (timestamp in SECONDS).
 * Held while <Precompile/> waits on async shader compilation: drawing an unfinished program
 * would block the main thread on it.
 */
export function ClockBridge() {
  const advance = useThree((s) => s.advance);
  useEffect(
    () =>
      onFrame((time) => {
        if (!bridge.precompiling) advance(time, true);
      }),
    [advance],
  );
  return null;
}
