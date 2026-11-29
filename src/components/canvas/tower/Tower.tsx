"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { useExperience } from "@/store/experience";
import { buildTower } from "./buildTower";
import { useXray } from "./useXray";

/** Procedural tower (default). Swapped for <TowerGLB> when a model URL is configured. */
export function Tower() {
  const build = useMemo(() => buildTower(), []);
  const time = useRef(0);
  useEffect(() => () => build.dispose(), [build]);
  useXray(build.solidMaterials);
  useFrame((_, delta) => {
    if (useExperience.getState().viewScene !== "tower") return;
    time.current += Math.min(delta, 0.1);
    build.flicker(time.current);
  });
  return <primitive object={build.group} />;
}
