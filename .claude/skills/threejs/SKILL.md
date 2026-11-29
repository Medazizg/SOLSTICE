---
name: threejs
description: Official three.js reference (API, TSL node shading, WebGPU, post-processing, lighting, shadows) from the three.js repo's llms docs, plus how they apply to this project's pinned r180 + React Three Fiber stack. Use when writing or changing three.js / R3F / drei code, shaders, materials, lights or render passes, or when unsure whether an API exists in r180.
---

# three.js reference

Source: `docs/llms.txt` and `docs/llms-full.txt` from https://github.com/mrdoob/three.js (branch `dev`,
fetched 2026-11-28, written for **r187**). The repo ships no Claude skill of its own; this wraps its
LLM docs.

## Version check first

This project pins **three r180** (`node_modules/three/src/constants.js` → `REVISION`), with
`@react-three/fiber` 9, `@react-three/drei` 10 and `postprocessing` 6. The reference is newer:

- Before using an API from the reference, confirm it exists in r180: grep
  `node_modules/three/src` or `node_modules/@types/three`. The installed source wins over the docs.
- Addons import from `three/examples/jsm/...` here (as existing code does), which is the same tree
  as `three/addons/...`.

## Do not migrate the stack

The reference recommends WebGPURenderer, TSL and NodeMaterials for custom shading. This project
deliberately uses **WebGLRenderer** (created by R3F's `<Canvas>`), `onBeforeCompile` shader patches
on `MeshStandardMaterial` (`src/lib/planMaterials.ts`), raw `ShaderMaterial`s, and the
`postprocessing` composer (`src/components/canvas/Effects.tsx`). TSL / NodeMaterials don't run
under WebGLRenderer's classic material path and won't compose with the existing effects.

- Keep new materials on the existing pattern. Do not switch to `three/webgpu`, `three/tsl` or
  `*NodeMaterial` unless the user explicitly asks for a WebGPU migration.
- The import-map / CDN advice in the reference is for plain HTML pages. This is a Next.js app;
  import from the `three` package.

## Reading the reference

`reference/llms-full.txt` is about 380 KB (8.6k lines). Never read it whole. Grep for the topic and
read only that section:

- Headings: `grep -n "^## " reference/llms-full.txt`
- Lines 1–268: LLM guidelines and complete code examples (renderer choice, animation loop,
  controls, loaders, resizing).
- Line 269 onward: TSL complete reference. Notable sections: Lighting / Lights / Shadows (~4205),
  Fog / Background (~4551), Post-Processing (~4871), Output Color Transform (~5160),
  GLSL / WGSL transpiler (~7468).

`reference/llms.txt` (5 KB) is the short guideline version and is fine to read in full.

## Project budgets to respect

60 FPS and under 120 draw calls / 500k triangles (`src/lib/budget.ts`, measured by
`PerfProbe`; `?debug` shows the HUD and `window.__perfSample()`). Prefer instancing and shared
programs. Changing the light count or env-map size recompiles every lit program (see the header of
`src/components/canvas/Lighting.tsx`).

## Refreshing the docs

```sh
curl -sL https://raw.githubusercontent.com/mrdoob/three.js/dev/docs/llms.txt -o .claude/skills/threejs/reference/llms.txt
curl -sL https://raw.githubusercontent.com/mrdoob/three.js/dev/docs/llms-full.txt -o .claude/skills/threejs/reference/llms-full.txt
```

Update the fetched date and revision above when you do.
