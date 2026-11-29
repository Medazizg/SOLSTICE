/**
 * Which tower to render.
 *   NEXT_PUBLIC_TOWER_GLB=/models/tower.glb   → the real model (build-time)
 *   ?debug&towerglb=/models/x.glb             → QA override (only paths under /models/)
 *   neither                                   → the procedural tower
 *
 * `npm run glb:compress` writes every model twice: `x.glb` (2048 px textures) and `x.1k.glb`
 * (1024 px). LOW and MEDIUM ask for the 1k file first and fall back to the full one.
 */
import { DEBUG } from "./debug";
import { type Quality, TIERS } from "./quality";

export interface TowerSource {
  url: string;
  /** Tried first on LOW / MEDIUM; null on HIGH. */
  url1k: string | null;
}

export function towerGlbUrl(quality: Quality): TowerSource | null {
  let url: string | null = process.env.NEXT_PUBLIC_TOWER_GLB || null;
  if (typeof window !== "undefined" && DEBUG) {
    const q = new URLSearchParams(window.location.search).get("towerglb");
    if (q && /^\/models\/[\w.-]+\.glb$/.test(q)) url = q;
  }
  if (!url) return null;
  const url1k = TIERS[quality].textures1k && !url.endsWith(".1k.glb") ? url.replace(/\.glb$/, ".1k.glb") : null;
  return { url, url1k };
}
