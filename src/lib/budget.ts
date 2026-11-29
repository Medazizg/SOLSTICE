/** Performance budget — enforced statically by scripts/check-budget.mjs and at runtime by PerfProbe. */
export const BUDGET = {
  firstLoadBytes: 8 * 1024 * 1024,
  heroGlbBytes: 4 * 1024 * 1024,
  drawCalls: 120,
  triangles: 500_000,
} as const;
