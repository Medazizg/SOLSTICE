/** Debug handles (window.__xp, __gsap, __xfade, HUD) — always in dev, opt-in via `?debug` in prod. */
export const DEBUG: boolean =
  process.env.NODE_ENV !== "production" || (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug"));
