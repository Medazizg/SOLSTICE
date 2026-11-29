/**
 * Quality tiers: one table, read everywhere.
 *
 *            dpr   post-processing                    particles  water    sky     textures  shadows
 *   high     2     bloom ½ res · 6 mips · MSAA 4      all        shader   shader  2048      2048
 *   medium   1.5   bloom ½ res · 4 mips · no MSAA     half       shader   shader  1024      1024
 *   low      1     OFF (direct render)                none       flat     image   1024      512
 *
 * DPR never exceeds the screen's own. The site always runs HIGH, pinned (canvas/Stage), so drei's
 * <PerformanceMonitor> never steps it down; `?tier=low|medium|high` overrides it for testing.
 * The device probe (lib/device) still runs, for WebGL detection and the debug log.
 * Bloom mip levels matter most: each level is a down- AND an up-sample draw.
 */
export type Quality = "high" | "medium" | "low";
export const LADDER: readonly Quality[] = ["low", "medium", "high"];

export interface TierConfig {
  dpr: number;
  post: boolean;
  msaa: number;
  bloomScale: number;
  bloomLevels: number;
  /** Fraction of the dust motes drawn. */
  particles: number;
  /** Ripple/reflection water shader; off → flat fogged plane. */
  waterShader: boolean;
  /** Procedural sky shader; off → static equirect image. */
  skyShader: boolean;
  /** Serve 1024 px texture variants (GLB `.1k` files, room images halved). */
  textures1k: boolean;
  /** Re-decode image textures at ½ (low tier only). */
  halfTextures: boolean;
  autoRotate: boolean;
  shadowMap: number;
}

export const TIERS: Record<Quality, TierConfig> = {
  high: { dpr: 2, post: true, msaa: 4, bloomScale: 0.5, bloomLevels: 6, particles: 1, waterShader: true, skyShader: true, textures1k: false, halfTextures: false, autoRotate: true, shadowMap: 2048 },
  medium: { dpr: 1.5, post: true, msaa: 0, bloomScale: 0.5, bloomLevels: 4, particles: 0.5, waterShader: true, skyShader: true, textures1k: true, halfTextures: false, autoRotate: true, shadowMap: 1024 },
  low: { dpr: 1, post: false, msaa: 0, bloomScale: 0.5, bloomLevels: 4, particles: 0, waterShader: false, skyShader: false, textures1k: true, halfTextures: true, autoRotate: false, shadowMap: 512 },
};

export const QUALITY_LABEL: Record<Quality, string> = { high: "High", medium: "Medium", low: "Low" };

/** `?tier=` override, or null for automatic. */
export function pinnedTier(): Quality | null {
  if (typeof window === "undefined") return null;
  const t = new URLSearchParams(window.location.search).get("tier");
  return isQuality(t) ? t : null;
}

export function isQuality(v: unknown): v is Quality {
  return v === "low" || v === "medium" || v === "high";
}

const STORE_KEY = "solstice:quality";

/** The visitor's manual choice from the quality toggle (null = automatic). */
export function storedQuality(): Quality | null {
  try {
    const v = localStorage.getItem(STORE_KEY);
    return isQuality(v) ? v : null;
  } catch {
    return null;
  }
}

export function storeQuality(q: Quality | null): void {
  try {
    if (q) localStorage.setItem(STORE_KEY, q);
    else localStorage.removeItem(STORE_KEY);
  } catch {
    /* private mode: the choice lasts for this visit */
  }
}
