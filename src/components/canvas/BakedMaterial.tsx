"use client";

/**
 * <BakedMaterial map={bakedTexture} />
 *
 * Unlit material for baked lighting: MeshBasicMaterial with the Blender "Combined" bake as `map`.
 * No lights, no shadows, no runtime shading — the texture IS the final lit surface. It still goes
 * through ACES + exposure (toneMapped) so baked and real-time scenes share one grade.
 *
 * The bake lives on the mesh's second UV set (Blender "UVMap_Bake" → glTF TEXCOORD_1 → three `uv1`),
 * so the texture samples UV channel 1 while the first UV set stays free for tiling textures.
 * Loaded GLBs use the imperative twin, `toBakedMaterial()` in lib/baked.ts.
 */
import { useMemo } from "react";
import type * as THREE from "three";
import { BAKE_UV_CHANNEL, prepareBakedTexture } from "@/lib/baked";

export interface BakedMaterialProps {
  map: THREE.Texture;
  channel?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
}

export function BakedMaterial({ map, channel = BAKE_UV_CHANNEL, ...rest }: BakedMaterialProps) {
  // Synchronous (idempotent): the UV channel is part of the shader program, so it must be set
  // before the first compile, not in an effect after it.
  const tex = useMemo(() => prepareBakedTexture(map, channel), [map, channel]);
  return <meshBasicMaterial map={tex} toneMapped {...rest} />;
}
