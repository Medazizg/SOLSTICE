"use client";

/**
 * Real-model tower. Suspends until the GLB is loaded (Draco / Meshopt / KTX2), merged per
 * material, texture-halved on the low tier and uploaded — so the boot loader covers ALL of it.
 * Registers the model's unit frames + height, so hit planes / cameras follow the real geometry.
 */
import { useThree } from "@react-three/fiber";
import { use, useEffect, useLayoutEffect } from "react";
import type * as THREE from "three";
import { bridge } from "@/lib/bridge";
import { loadGLTF } from "@/lib/glb/loaders";
import { type PreparedTower, prepareTower } from "@/lib/glb/prepareTower";
import { setModelLayout } from "@/lib/layout";
import type { TowerSource } from "@/lib/towerSource";
import { TIERS } from "@/lib/quality";
import { halveTexturesIn } from "@/lib/textureScale";
import { useExperience } from "@/store/experience";
import { useXray } from "./useXray";

const cache = new Map<string, Promise<PreparedTower & { halved: boolean; loadMs: number }>>();

function load(src: TowerSource, gl: THREE.WebGLRenderer) {
  const key = src.url1k ?? src.url;
  let p = cache.get(key);
  if (!p) {
    const t0 = performance.now();
    let got1k = false;
    // 1024 px variant first on LOW / MEDIUM; a missing variant falls back to the full file.
    const file = src.url1k
      ? loadGLTF(src.url1k, gl).then(
          (g) => ((got1k = true), g),
          () => loadGLTF(src.url, gl),
        )
      : loadGLTF(src.url, gl);
    p = file.then(async (gltf) => {
      const prepared = prepareTower(gltf.scene);
      // The 1k file already IS the small version; only the full file gets halved on LOW.
      const half = !got1k && TIERS[useExperience.getState().quality].halfTextures;
      if (half) await halveTexturesIn(prepared.group);
      // Upload every texture now, under the loader — never on a visible frame.
      prepared.group.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (!mat) return;
        for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) gl.initTexture(v as THREE.Texture);
      });
      return { ...prepared, halved: half, loadMs: Math.round(performance.now() - t0) };
    });
    cache.set(key, p);
  }
  return p;
}

export function TowerGLB({ src }: { src: TowerSource }) {
  const gl = useThree((s) => s.gl);
  const tower = use(load(src, gl));

  // Hit planes, facade cameras, hover card and hero framing now measure the real model.
  useLayoutEffect(() => {
    setModelLayout(tower.frames, tower.top);
    bridge.glbStats = { ...tower.stats, loadMs: tower.loadMs };
    return () => setModelLayout(null, null);
  }, [tower]);

  // Dropping to the low tier later: halve the model's textures in place (one-time re-upload).
  useEffect(
    () =>
      useExperience.subscribe(
        (s) => TIERS[s.quality].halfTextures,
        (half) => {
          if (half && !tower.halved) {
            tower.halved = true;
            void halveTexturesIn(tower.group);
          }
        },
      ),
    [tower],
  );

  useXray(tower.solidMaterials);
  return <primitive object={tower.group} />;
}
