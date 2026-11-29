"use client";

import { useFrame } from "@react-three/fiber";
import { type ReactNode, useRef } from "react";
import type * as THREE from "three";
import { type ViewScene, useExperience } from "@/store/experience";

/**
 * Shows its children only while `when` is the rendered scene. With `warmup`, it is also
 * visible under the loader so every program it needs (incl. shadow depth) compiles there.
 */
export function ViewGroup({ when, warmup = false, children }: { when: ViewScene; warmup?: boolean; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const s = useExperience.getState();
    g.visible = s.viewScene === when || (warmup && !s.loaderDone);
  });
  return <group ref={ref}>{children}</group>;
}
