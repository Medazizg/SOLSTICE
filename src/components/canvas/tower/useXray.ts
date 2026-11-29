"use client";

import { useFrame } from "@react-three/fiber";
import * as easing from "maath/easing";
import { useEffect, useRef } from "react";
import type * as THREE from "three";
import { parseUnitId } from "@/data/units";
import { LINE_INDEX } from "@/lib/layout";
import { isReducedMotion } from "@/lib/motion";
import { xrayUniforms } from "@/lib/xray";
import { useExperience } from "@/store/experience";

/**
 * Drives the shared x-ray uniforms for ANY tower (procedural or GLB): damped x-ray amount,
 * two-slot selection cross-fade, and depth-write off for ghosted opaque materials.
 */
export function useXray(solidMaterials: readonly THREE.Material[]): void {
  const selTarget = useRef(1);
  const activeSlot = useRef<"A" | "B">("B");

  // Selection → swap the inactive slot and blend to it (no React render involved).
  useEffect(
    () =>
      useExperience.subscribe(
        (s) => s.selectedId,
        (id) => {
          const p = id ? parseUnitId(id) : null;
          if (!p) return;
          const next = activeSlot.current === "B" ? "A" : "B";
          const slot = next === "A" ? xrayUniforms.uSelA : xrayUniforms.uSelB;
          slot.value.set(p.floor, LINE_INDEX[p.line]);
          activeSlot.current = next;
          selTarget.current = next === "A" ? 0 : 1;
          // First selection from hero: snap the blend, there is nothing to cross-fade from.
          if (xrayUniforms.uXray.value < 0.01) xrayUniforms.uSelMix.value = selTarget.current;
        },
      ),
    [],
  );

  useFrame((_, delta) => {
    const s = useExperience.getState();
    const reduced = isReducedMotion();
    // damp (not lerp) — framerate-independent at 60Hz and 120Hz.
    easing.damp(xrayUniforms.uXray, "value", s.mode !== "hero" ? 1 : 0, reduced ? 0.001 : 0.45, delta);
    easing.damp(xrayUniforms.uSelMix, "value", selTarget.current, reduced ? 0.001 : 0.3, delta);
    // Ghosted parts stop writing depth so the core reads through the shell.
    const writeDepth = xrayUniforms.uXray.value < 0.02;
    for (const m of solidMaterials) m.depthWrite = writeDepth;
  });
}
