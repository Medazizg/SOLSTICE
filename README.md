# Solstice Residences — 3D experience

Next.js + React Three Fiber. Tower → façade → floor-plan dollhouse → room views.

```bash
npm run dev          # http://localhost:3000   (?debug for the HUD, ?tier=low|medium|high to pin quality)
npm run build        # next build + static performance budget (scripts/check-budget.mjs) → Node / Vercel
npm run build:static # static export → ./out for Cloudflare Pages (see "Deploy")
npm run typecheck
node scripts/fetch-textures.mjs   # (re)build the plan's PBR texture sets → public/textures/plan/
npm run glb:compress # every assets/models/*.glb → public/models/<name>.glb (2048 px) + <name>.1k.glb (1024 px)
npm run sky:bake     # bake the LOW tier's static sky → public/textures/sky/dusk.webp
```

Performance budget: **60 FPS, < 120 draw calls, < 500k triangles** (`src/lib/budget.ts`, enforced by `PerfProbe`).

---

## Deploy

The same code ships to two kinds of host. Everything except `/api/appointment` is static on both.

| | Node host (Vercel, `next start`) | Cloudflare Pages |
|---|---|---|
| Build command | `npm run build` | `npm run build:static` |
| Output | `.next` | `out/` |
| `/api/appointment` | Next route `src/app/api/appointment/route.server.ts` | Pages Function `functions/api/appointment.ts` |
| Webhook setting | env var `BOOKING_WEBHOOK_URL` | Pages variable `BOOKING_WEBHOOK_URL` (read from the Function's `env`, not `process.env`) |
| Rate limit store | memory, per instance | memory per isolate, or the `RATE_LIMIT_KV` KV binding if one is bound |

**One handler.** Both endpoints call `src/lib/appointment.ts`. It uses standard `Request`/`Response`
and relative imports only, so the Pages Function bundles it as is. Both give the same responses:

| Request | JSON (enhanced form) | Form post (no JavaScript) |
|---|---|---|
| valid, delivered | `200 {ok:true}` | `303 → /residences/requested` |
| honeypot `company` filled | `200 {ok:true}` (quietly dropped) | `303 → /residences/requested` |
| unreadable body | `400 bad_request` | `303 → /residences/request-failed?reason=bad_request` |
| invalid fields | `422 invalid` + `errors` per field | `303 → …?reason=invalid` |
| over 5 requests per IP per 10 min | `429 rate_limited` + `Retry-After` | `303 → …?reason=rate_limited` |
| no webhook set | `503 not_configured` | `303 → …?reason=not_configured` |
| webhook failed | `502 upstream` | `303 → …?reason=upstream` |

Validation is `validateBooking` in `src/lib/booking.ts`, shared with the form. Name and email are
required. Phone is optional and checked for format when given. Residence is optional and must be
an unsold unit id when given. A preferred date is required and cannot be in the past.

**How the static build leaves the Next route out.** The route file is named `route.server.ts`.
`next.config.ts` adds `server.ts` to `pageExtensions` only on server builds, so the export never
sees it. Nothing is moved or deleted. `build:static` runs `tsc`, exports to `out/`, and sets aside
any Node build in `.next` while it runs, so the two builds never overwrite each other.

**Cloudflare setup.** Functions are only compiled for Git-connected projects or
`npx wrangler pages deploy out`. Dashboard drag-and-drop uploads the static files without
`functions/`, so the booking form has no endpoint there.
- Git: build command `npm run build:static`, output directory `out`, root directory empty (the
  repo root, where `functions/` is).
- CLI: `npm run build:static && npx wrangler pages deploy out`, run from the repo root.
- Variables: set `BOOKING_WEBHOOK_URL` (as a secret). Optionally bind a KV namespace as
  `RATE_LIMIT_KV`.
- Local test: `npx wrangler pages dev out --binding BOOKING_WEBHOOK_URL=<url>`.

**Availability is client-side on both hosts.** `/availability` is a static page. Filtering,
sorting and paging (24 per page) run in the browser over the 128-unit array, and the state
lives in the query string (`?beds=3&aspect=ocean&page=2`), so a filtered view can be shared,
bookmarked and restored with back/forward. The server HTML is the unfiltered first page plus the
full inventory as JSON-LD. Without JavaScript the filter controls don't apply.

---

## Mobile

### Quality tiers (`src/lib/quality.ts`, `src/lib/device.ts`)

| | DPR | Post | Particles | Water | Sky | Textures | Shadows |
|---|---|---|---|---|---|---|---|
| **HIGH** | 2 | bloom ½ res, 6 mips, MSAA 4 | all | shader | shader | 2048 | 2048 |
| **MEDIUM** | 1.5 | bloom ½ res, 4 mips | half | shader | shader | 1024 | 1024 |
| **LOW** | 1 | none | none | flat plane | static image (9 KB) | 1024 | 512 |

DPR never exceeds the screen's own.

- **Detection.** Before the canvas exists, `probeDevice()` opens a throwaway WebGL context, reads
  the GPU string where the browser allows it, and releases the context.
  - Desktop with a discrete or Apple-silicon-class GPU → HIGH.
  - Integrated graphics, and every phone → MEDIUM.
  - LOW: software rendering, Save-Data, or a phone that is weak (Adreno ≤ 5xx, Mali-4xx/T/G5x,
    PowerVR, ≤ 3 GB RAM, ≤ 4 cores).
  - **iOS is judged differently.** WebKit clamps `hardwareConcurrency` (≤ 4, against
    fingerprinting), has no `deviceMemory` and masks the GPU as "Apple GPU", so the Android signals
    would put every iPhone on LOW. On iOS, LOW means no WebGL2 or iOS ≤ 15 (the last release for
    iPhone 7 and older). Everything else starts on MEDIUM, and PerformanceMonitor takes it from there.
  - Instagram, Facebook and other in-app browsers never start above MEDIUM.
- **Current setting: always HIGH.** By request, every device runs HIGH, pinned (`canvas/Stage.tsx`),
  and the nav no longer has a quality toggle. The detection above only feeds the debug log; the
  runtime `<PerformanceMonitor>` cannot step down while the tier is pinned. `?tier=` still
  overrides for QA. Trade-off: weak phones and in-app browsers no longer get a lighter tier, so
  check them before launch (to restore automatic tiers, use `profile.tier` unpinned in `Stage.tsx`).

### Touch

There is no hover on touch. **The first tap selects and shows the card; a second tap confirms.**
- Tower: tap a unit for its card, then tap the unit again or the card ("Tap to view") to fly to it.
- Plan: tap a room (in 3D, its label, or the sheet's list) to frame it, then tap it again to enter.

A finger dragging across the tower or plan never counts as a hover, and a press that travelled more
than 10 px is never a tap.

| View | One finger | Two fingers | Wheel |
|---|---|---|---|
| Façade (`tower/TowerControls.tsx`) | orbit around the tower (±52°) and raise / lower the eye | pinch = zoom, midpoint = pan | zoom |
| Plan (`plan/PlanControls.tsx`) | orbit, with inertia | pinch = zoom, midpoint = pan | zoom |
| Pano (`room/RoomControls.tsx`) | look | pinch = zoom | zoom |

Façade gestures are offsets on top of the framed pose (`lib/towerGesture.ts`). Every navigation
resets them, so a new residence always lands framed.

`touch-action: none` is set on the canvas only, in every state except the hero, where it is `pan-y`
because vertical swipes scroll the page and that scroll drives the hero descent.

### Layout

**Phone layout = under 768 px wide, or 500 px tall or less.** The second condition is a phone in
landscape (844 × 390). It is wider than any width breakpoint, but has no room for side panels.
One rule is used everywhere: the `desk:` Tailwind variant in `globals.css` (side panels, desktop
nav) and `PHONE_MQ` in `lib/device.ts` (sheets, labels, camera framing). Overlay components use
`desk:`, not `sm:`/`md:`.

- **Bottom sheets.** On phone layouts, the residence panel, the plan panel and the availability list
  become bottom sheets (`ui/BottomSheet.tsx`). They peek the essentials, drag up or tap the handle
  to expand, and fling down to close the availability list. Safe-area insets are respected, so
  notches and in-app toolbars don't cover anything.
- **Landscape phones.** The residence and plan sheets dock bottom-right at min(380 px, 46 vw)
  (the `short:` variant). The façade camera frames the residence in the free left half.
- **Room labels.** On phone layouts, the plan's room labels hide all but the selected room's; the
  sheet lists every room.

### Assets

`npm run glb:compress` runs, for every source GLB in `assets/models/`, twice:

```
gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress ktx2 --texture-size 2048 --simplify
gltf-transform optimize in.glb out.1k.glb --compress meshopt --texture-compress ktx2 --texture-size 1024 --simplify
```

- **KTX2 encoder.** The CLI's KTX2 step needs [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases)
  (`ktx` / `toktx` on PATH). Without it, the script runs the same command with
  `--texture-compress false` and encodes KTX2 with the in-repo Basis encoder (WASM). The result is
  equivalent, with no native install.
- **Variants.** LOW and MEDIUM load `x.1k.glb` and fall back to `x.glb` if the 1k file is missing.
  Room images are halved to 1280 px on LOW.

### Loading

- **WebGL after first paint.** The canvas chunk (R3F, postprocessing, scene code) is requested only
  after the first frame is presented (`useAfterFirstPaint` in `Experience.tsx`). On a fast
  connection it would otherwise arrive and parse before the server-rendered headline paints.
  Measured: simulated LCP 5.3 → 3.5 s, simulated TBT ~2.6 → ~1.3 s.
- **Lazy dollhouse.** The dollhouse is its own JS chunk, and its textures (~0.3 MB since the painted look: oak albedo, normal maps, grunge) load on
  first intent. Hovering, focusing or touching "Explore floor plan" or the Rooms strip starts the
  download; navigation starts it at the latest. The façade → plan dissolve waits until textures
  are in and shaders are compiled (`lib/planAssets.ts`).
- **Room images.** These already load one room at a time (see Room views).
- **Shader compilation.** Shaders compile in parallel (`KHR_parallel_shader_compile`, see
  `canvas/Precompile.tsx`), with the environment and fog in place first so nothing compiles twice.
  The render loop is held until compilation finishes. This took main-thread shader stalls during
  boot from 2.2 s to 0.12 s.

### In-app browsers (Instagram, Facebook)

They are detected from the user agent and never start above MEDIUM.

- **Context loss** (common there under memory pressure). `webglcontextlost` is handled: the page
  stays alive and shows the static hero (`public/fallback/`, renders of the hero itself, 125 KB
  landscape and 74 KB portrait). When the context comes back, a fresh canvas is rebuilt behind the
  image. If it doesn't come back within 3 s, a **Resume 3D** button rebuilds it.
- **No WebGL at all**, or a renderer that fails to start, gives the same static hero, permanently.
  Residences, prices and details keep working over it, and in-app visitors get an "Open in
  browser" hint.
- **Older WebKit.** Media-query listeners use a fallback for the older WebKit some in-app browsers
  still ship.

### Measured
Measured 2026-11-27 on the production build (`next build && next start`), Lighthouse 12.8.2 and
Chrome 158, headless, on this dev machine (RTX 4060 Ti). Phones are emulated (390 × 844 @ 3×,
touch, iOS user agents incl. Instagram / Facebook, CPU slowdown). The GPU is still a desktop card,
so FPS shows CPU-side headroom, not phone-GPU performance. **Confirm on real devices** (see
"Not yet verified" below).

**Lighthouse, mobile profile, 3 runs each.**

| Mode | Score | LCP | CLS | TBT | Transferred |
|---|---|---|---|---|---|
| Applied throttling (DevTools: network and 4× CPU actually throttled) | 72–73 | **1.4–1.5 s** ✓ | 0.031 | 1.6–2.0 s | 724 KB |
| Simulated (Lighthouse / PageSpeed default) | 66–67 | **3.5 s** ✗ | 0.012 | 1.2–1.4 s | 724 KB |

- **LCP element.** The hero headline (server-rendered).
- **Why simulated LCP still fails.** Lantern counts every task that finished before the first frame
  in its unthrottled trace, then multiplies them. Lighthouse starts a fresh Chrome per run, and here
  that browser presents its first frame only at ~400 ms, although Chrome *painted* the content at
  ~130 ms. Hydration falls inside that window and gets counted. In a warm browser the page as served
  reaches first contentful paint at 120–132 ms (the same as with all JS blocked), so the headline
  itself depends on no script.
- **Next lever, if a PageSpeed number has to pass.** three.js core (379 KB raw, 99 KB gz) is in the
  *first-load* bundle. UI modules import small helpers from `lib/plan` → `lib/layout`, from
  `lib/roomTextures`, and drei's `useProgress`, and those drag three in. Splitting the pure-data
  parts of `lib/plan` / `lib/layout` from the THREE pose code takes it out of the pre-hydration
  bundle. Visitors wouldn't notice (the loader waits for three anyway), but the lab number would move.

**FPS** (hero idle, façade idle, plan while orbiting with a one-finger drag; 5 s samples;
`?tier=` pinned; phone profile with the Instagram iOS user agent):

| Tier | Phone @ 4× CPU | Phone @ 6× CPU |
|---|---|---|
| HIGH | 160 / 161 / 155 | 99 / 116 / 95 |
| **MEDIUM** | **158 / 156 / 146** | **103 / 119 / 79** |
| LOW | 161 / 164 / 149 | 125 / 131 / 112 |

165 is the headless display cap. Worst single frame while orbiting the plan on MEDIUM at 4× CPU:
48 ms (occasional, not sustained). Draw calls: façade 19, plan 10–11.

**Tier detection** (`probeDevice`, emulated profiles):

| Profile | Before | After |
|---|---|---|
| iPhone, Safari / Instagram / Facebook (iOS 18) | LOW (cores clamped) | MEDIUM |
| iPhone on iOS 15 (Instagram) | LOW | LOW |
| Android Instagram / Facebook WebView | MEDIUM | MEDIUM |

**In-app browsers** (Instagram and Facebook iOS user agents): context lost → static hero shown,
then a rebuilt canvas once restored. Never restored → "Resume 3D" after 3 s, which rebuilds it. No
WebGL at all → static hero, DOM UI working, "Open in browser" hint. No page errors in any path.

**Not yet verified:** real phone GPUs, and the actual Instagram / Facebook WebViews (emulation uses
their user agents and iOS WebKit's clamped values, not their engines). Before launch: open the
URL from an Instagram DM and a Facebook post on one current iPhone and one mid-range Android,
with `?debug` for the HUD.

**What got it there:**

| Fix | Before | After |
|---|---|---|
| Parallel shader compile, env + fog set before compiling (main-thread shader stall at boot) | 2.2 s | 0.12 s |
| Async precompile (simulated TBT) | 9.2 s | ≈ 2.5–5 s |
| Hero headline painted under the loader, CSS inlined (LCP with applied throttling) | 12.0 s | median 2.4 s |
| Plan shadow map frozen unless walls move (≤ 15 Hz) | 33 fps | 50 fps |
| No backdrop blur on layers that move with the 3D on touch, no moving hidden labels (main-thread Layerize while orbiting: 1,120 ms → 17 ms per 4 s) | 40 fps | 88 fps |
| WebGL chunk requested after first paint (simulated LCP / simulated TBT) | 5.3 s / ~2.6 s | 3.5 s / ~1.3 s |

Plan rows are MEDIUM at 4× CPU, orbiting.

---

## Detail layer

Everything here is DOM or CSS on top of the canvas and adds no draw calls. Per-frame work (cursor,
grain) is transform-only on composited layers.

**Loader** (`ui/Loader.tsx`). The project name in the display serif and a 1px progress line. It
dismisses only when drei's `useProgress` is at 100 and idle, `<Preload all />` has compiled every
program and uploaded every texture, real frames (post included) have been presented
(`ReadySignal`), and webfonts are in. Then the veil fades over 900 ms while the camera pushes in
from 1.65× further back over 2.5 s (`introPose` in `CameraRig`).

**Cursor** (`ui/Cursor.tsx`, fine pointers only). A damped ring plus a tight brass dot. Over
something interactive the ring grows 2.5× and names the action: **View residence** (tower unit),
**Enter room** (plan room), **Drag to rotate** (empty plan), **Drag to look** (pano). DOM elements
opt in with `data-cursor="…"`. Plain buttons get a 1.45× ring and no label, so the cursor never
writes over a control's own text. Touch devices keep the native cursor.

**Typography.** Display text is Cormorant Garamond 300, used for room names, prices and residence
numbers. UI text is Jost, uppercase, with 0.18em tracking (the `label` utility in `globals.css`).
Every changing sf, price, floor or area value is a `<CountUp>` that tweens from the value on screen
and never snaps.

**Motion tokens** (`src/lib/motion.ts`, which every animation uses):

| | Easing | Duration |
|---|---|---|
| UI | `cubic-bezier(0.22, 1, 0.36, 1)` (CSS `ease-lux`; GSAP `EASE_UI` is the same curve via CustomEase) | 400–600 ms |
| Camera | `power2.inOut` | 1.2–1.8 s (the loader push-in is the single 2.5 s move) |
| Reveals | `power4.out` | 70 ms stagger between siblings |

**Chrome.** 3% animated film grain, a warm radial vignette, and a 1px hairline frame inset 12 px
(20 px from `sm`). All three use `pointer-events: none`.

**Sound** (`src/lib/sound.ts`). Muted by default, toggled in the nav. A soft low pad, a click when
a unit is selected, and a woosh on room entry. Everything is synthesised with the Web Audio API, so
it ships **0 KB** of audio (the limit was 400 KB). The AudioContext is created only inside a user
gesture and is suspended while sound is off or the tab is hidden. A stored "on" preference
re-arms on the first click or key press.

**Accessibility.**
- `prefers-reduced-motion`: every duration becomes 0.01 s (`dur()` in JS, a matching rule in CSS),
  and auto-rotate, Ken Burns, the pano's idle drift, cursor lag and smooth wheel scrolling are off.
- Keyboard equivalents of every interactive 3D element are in the availability panel:
  - every unit has a row, including sold ones, which the tower also lets you open;
  - focusing a row lights that unit on the tower;
  - the selected residence's **Rooms** strip opens its floor plan or any room, even from the façade.
- The panel can be opened from the nav in every state (the **Residences** button, an icon on phones).
- Inside a room, ← / → step rooms, Shift + ← / → turn a pano, and Esc goes back.

---

## Realism

Real-time WebGL can't match an offline render, so the strategy is **fake the light, don't compute it**.
Everything below applies to the plan dollhouse (`src/components/canvas/plan/`), the only scene seen
up close. Room interiors are pre-rendered images, shown exactly as delivered (see [Room views](#room-views)).

| # | What | Where |
|---|------|-------|
| 1 | Baked lighting: `USE_BAKED` flag, `<BakedMaterial>`, Blender pipeline below | `src/lib/baked.ts`, `src/components/canvas/BakedMaterial.tsx`, `plan/BakedPlan.tsx` |
| 2 | Real-world scale: every dimension in one `DIM` table | `src/lib/plan.ts` |
| 3 | Bevels: 3 mm on walls, 20 mm on furniture / stone / ceramics, 40 mm on upholstery and planting | `src/lib/plan.ts`, `src/lib/planMaterials.ts` |
| 4 | Painted-model materials: exact per-instance roughness (no ARM maps), soft normal maps, oak albedo remapped to pale honey per plank | `src/lib/planMaterials.ts` |
| 5 | Lavender contact occlusion under furniture and along wall feet, plus a one-shot `ContactShadows` under the slab | `makeContactMaterial()`, `plan/PlanStage.tsx` |
| 6 | Imperfection shader (roughness drift, dirt) is still there but set to 0 everywhere: a painted model is clean | `FRAG_COLOR` / `FRAG_ROUGH` in `planMaterials.ts` |
| 7 | Grade: ACES Filmic on the tower (exposure 1.1); **Khronos PBR Neutral** in the plan (exposure 1.45), so material colours render true; sRGB output; bloom and vignette faded out in the plan | `Lighting.tsx`, `Effects.tsx` |

### Plan look: scale model in the tower's palette

The plan reads as a physical model photographed on a table. Everything is set per view, because
the tower and the plan share one renderer and one scene (`canvas/Lighting.tsx`):

| | Plan | Notes |
|---|---|---|
| Camera | FOV 24°, 38° above horizontal, polar clamp 28°–55° from vertical, full yaw | `lib/planOrbit.ts`; `fitRadius` pulls back to keep the fill |
| Lights | ambient `#FBFAF8` · hemisphere `#FFFCF8`/`#F1EEEB` (near-neutral fill) · key `#FFF4E6` from (10, 16, 8), ratios 1.15 : 0.9 : 2.4, run at 0.55× | Measured with Neutral tone mapping: walls `#F1E9E0`, wood `#DCBA8F`, sofa `#F4ECE3`. The earlier pink fill (`#EFD9E4`) tinted every surface pink under Neutral; pink now lives only in the background and the lavender occlusion |
| Environment | procedural bright interior, baked once, swapped with the dusk map (same 256 PMREM, no recompile) | Not drei `<Environment preset="apartment">`: that fetches an HDR from a CDN at runtime and recompiles every lit program on its first frame |
| Shadows | no shadow maps anywhere (`shadows={false}`); `ContactShadows` black at 0.6 rendered once per appearance; one AO decal `#9C8A78` (warm taupe) per furniture piece and along wall feet | |
| Background | CSS radial gradient `#2C2229 → #1A161C → #0F1014 → #0A0C10` (the tower's dusk, darkened to ink) behind the canvas, which clears to transparent in the plan | 0 draw calls. Chrome is the tower's: ink plan card, bone/mist text, brass accents |
| Glass wall | floor-to-ceiling along the terrace, glass `#BFDCF2` at 0.16 (balustrade `#D6E6F4`), white mullions 0.06 m every ~1.2 m that drop with the cutaway, a dusk card `#5E4258 → #D9A06E` (glass height, max 0.7) beyond the terrace, `#CBDDF0` light pool (0.2) on the floor inside | The card fades in only while the camera looks through the glass from inside |
| Labels | ink chips (0.72 + 14 px blur on desktop; 0.86 and no blur on touch), bone serif names, mist areas, brass `#C9A227` dots, underline and floor highlight | Blur is desktop-only: on touch it cost 40 vs 88 fps while orbiting |

**Furniture kit** (`src/lib/plan.ts` → `makeKit`). Every piece is a composite of rounded boxes
(radius 0.02–0.03 m, on the shared bevelled instanced box) and round primitives (instanced
cylinders, metal cylinders, pot cones, emissive `#FFD9A8` shades, faceted foliage), built in its own
frame (front = +z) and placed with a quarter-turn rotation: sofa, armchair, king bed with
nightstands + lamps, round dining table + chairs, kitchen run (0.6 m doors, 3 mm seams, handles,
backsplash, uppers), island + stools, pendants, wardrobe, bathtub, shower, vanity, toilet, TV wall
(`#1A1A1C` screen, the only dark object), plants, rugs, desk, loungers, bistro table. Floors are a
generated plank CanvasTexture (18 cm planks, `#B99A74` seams, `#C7A47E`–`#D7B894` per plank,
3.6 m repeat, anisotropy 8) running along each room's long axis (`aUvRot`).
Measured 2026-11-28, unit 19A, desktop HIGH: **27 draw calls** (14 scene + 13 post), 65k
triangles, ~240 fps (headless cap) idle and orbiting.

Palette (`src/lib/plan.ts`): walls `#F7F2EC` r0.95 · caps `#FAF6F1` · slab edge `#EDE4DA` ·
floor `#C9A87C`–`#D7B894` r0.75 · soft goods `#FFFDF9` r1.0 · wood and cabinets `#D9BE98` r0.8 ·
stone, counters and sanitaryware `#F2EDE6` r0.5 · plants `#7E9B74` r0.9 · metal `#C7B49A` metalness 0.6 r0.35.
The layout has no TV, so nothing uses the `#3A3A3C` electronics colour.

### Scale

The slab top is `y = 0` and finishes are 50 mm thick, so every height below is measured from the
**finished floor** (`FFL`), not the slab.

| Element | Value |
|---|---|
| Ceiling (clear) | 2.70 m |
| Doors (clear opening) | 0.90 × 2.10 m, with a header up to the ceiling |
| Window sill | 0.45 m (bedrooms + bath; the living room has full-height sliders to the terrace) |
| Kitchen worktop | 0.90 m (870 mm carcass + 30 mm stone top) |
| Sofa seat / back | 0.42 / 0.82 m |
| Bed | 1.60 × 2.00 m, mattress top 0.50 m |
| Dining table / chair seat / chair back | 0.75 / 0.45 / 0.85 m |
| Counter stool | 0.65 m |
| Coffee table | 0.40 m |
| Balustrade | 1.05 m |

### Bevels on instanced geometry

The plan draws every box as an instance of a single unit cube, scaled per instance. A plain
`RoundedBoxGeometry` would stretch its bevel with that scale: a 21 m wall would get 2 m rounded
corners. So the geometry stores each vertex as *corner sign + unit offset*, and the vertex shader
rebuilds `corner · (size/2 − r) + offset · r` per instance. The bevel is therefore the same number
of millimetres on every box. The radius is per instance (`Mat.radius`) and is clamped to the
thinnest side. The `position` attribute stays a sharp unit box, so depth passes (ContactShadows)
see true-size boxes. Per-object `RoundedBoxGeometry` meshes would cost one draw each (~100 extra).

The tower is **not** bevelled at runtime. It is about 1,800 boxes seen from about 400 m, and a
bevelled box costs about 300 triangles instead of 12, which would blow the triangle budget for a
sub-pixel change. Give a GLB tower its bevels in Blender instead: Bevel modifier, 2–3 mm, with
*Harden Normals*.

### Textures

All CC0 from [polyhaven.com](https://polyhaven.com), 1k sources, re-encoded to WebP (912 KB total):

| Surface | Poly Haven set | Tile | Used for |
|---|---|---|---|
| `oak` | `oak_wood_planks` | 1.20 m | floors; terrace deck (silver tint) |
| `travertine` | `marble_01` | 1.50 m | bath floor, worktops, sills. Poly Haven has no set named travertine; this beige pitted stone tile is the closest match. |
| `wood` | `oak_veneer_01` | 1.83 m | furniture (tinted walnut / teak) |
| `linen` | `rough_linen` | 0.27 m | upholstery, bedding, rug |
| `plaster` | `plastered_wall_04` | 3.20 m | walls, lacquer, porcelain (tinted) |
| `brass` | procedural | 0.60 m | handle rails, lamp stems. Poly Haven has no brass or brushed-metal set. |
| `grunge` | procedural fBm | ~11 m | imperfection mask |

UVs are **box-mapped from plan-space metres** in the shader, so the tile sizes above are real.
Textures also run continuously across neighbouring boxes. The `wood`, `linen` and `plaster` albedos
are luminance-only *detail* maps: each instance's tint supplies the colour and the texture adds the
grain. That way one texture set serves every tint and every surface stays a single draw. Roughness
is `arm.G × per-instance multiplier × grunge drift`. Tints and multipliers live in the `C` palette
in `src/lib/plan.ts`.

### Draw calls (measured 2026-11-27, unit 19A, debug HUD)

| Plan (high-key look) | Draw calls | Triangles |
|---|---|---|
| Desktop 1440 × 900, HIGH, first frames (includes the one-shot ContactShadows render) | 22 | 48k |
| Desktop, HIGH, steady / orbiting | 10 | 48k |
| Phone 390 × 844, MEDIUM, steady / orbiting | 9–10 | 48k |

The shadow pass is gone (it was 6 draws per update). The baked path (`USE_BAKED`) is unchanged.

---

## Baked lighting

```
USE_BAKED = false   real-time preview: PBR + shadow map + contact-AO decals
USE_BAKED = true    static meshes use <BakedMaterial>: MeshBasicMaterial, baked texture as `map`,
                    no lights and no runtime shading
```

Switch it with `DEFAULT_USE_BAKED` in `src/lib/baked.ts`, with `NEXT_PUBLIC_USE_BAKED=1` at build
time, or with `?baked=1` / `?baked=0` in the URL. If no bake is registered for a unit, it falls back
to real-time.

**Export contract.** A baked GLB carries a second UV set named **`UVMap_Bake`** (glTF `TEXCOORD_1`,
three's `uv1`), and its material's *Base Color* texture is wired to that UV set. Any material that
matches this contract is swapped for `<BakedMaterial>` on load. That applies to the plan
(`BakedPlan`) and to a GLB tower (`prepareTower`). Objects named `glass*` stay real-time, because a
bake can't reflect. Objects named `cut_*` / `glass_*` keep the dollhouse cutaway: they're matched to
their wall by position and squashed onto their base.

The plan's depth depends on the line (A–D), so bake **one plan per line**. The terrace depth comes
from the floor you export.

### 1 · Export the plan from the app

1. `npm run dev`, open a unit (for example 19A) and go to its floor plan.
2. In the browser console, run `await __exportPlanGLB()`. This downloads `plan_unit_L19_A.glb`, which contains:
   - real bevelled geometry at the same radii as the runtime
   - box-mapped `UVMap` at real-world texture scale
   - one named material per surface × tint, with albedo, normal, roughness and AO, and emission on the lamp shades
   - objects `plan_static`, `cut_wall_N` (walls that drop in the cutaway) and `glass_N`
   - one render camera per room, `cam_<roomId>`, for the interior renders (see [Room views](#room-views))

### 2 · Bake in Blender (4.x, Cycles)

1. **File › Import › glTF 2.0** the exported GLB. Don't move it or apply any transforms: coordinates
   are plan-local metres, which is what the app expects back.
2. **Light it.** Add a Sun (warm, about 3–4 W/m², angle about 1°) and a world HDRI (any Poly Haven
   dusk HDRI, strength about 1). The lamp shades already emit. Keep the brightest diffuse surfaces
   below 1.0, because an 8-bit bake clips above that.
3. **Add the second UV channel.** In the *Scripting* tab, run:

   ```python
   import bpy
   objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and not o.name.startswith("glass")]
   for o in objs:
       uv = o.data.uv_layers.get("UVMap_Bake") or o.data.uv_layers.new(name="UVMap_Bake")
       o.data.uv_layers.active = uv                      # bake + edit this one…
       o.data.uv_layers["UVMap"].active_render = True    # …while textures keep reading UVMap
   bpy.ops.object.select_all(action="DESELECT")
   for o in objs: o.select_set(True)
   bpy.context.view_layer.objects.active = objs[0]
   ```

4. **Smart UV Project** (all those objects at once). Press *Tab* for multi-object Edit Mode, *A* to
   select all, then **UV › Smart UV Project** with Angle Limit 66° and Island Margin 0.005. Press
   *Tab* to go back to Object Mode. Every object now shares one 0–1 atlas.
5. **Create the 2048 px bake target** and make it the active node in every material:

   ```python
   img = bpy.data.images.get("plan_bake") or bpy.data.images.new("plan_bake", 2048, 2048, alpha=False, float_buffer=True)
   for m in {s.material for o in objs for s in o.material_slots if s.material}:
       nt = m.node_tree
       n = nt.nodes.get("BAKE_TARGET") or nt.nodes.new("ShaderNodeTexImage")
       n.name, n.image = "BAKE_TARGET", img
       for x in nt.nodes: x.select = False
       n.select = True; nt.nodes.active = n             # Cycles bakes into the active image node
   ```

6. **Render settings.** Set Render Engine to **Cycles** and Device to GPU. Set Sampling › Render to
   **512 samples**, and turn **Denoise** on with OpenImageDenoise.
7. **Bake.** In Render Properties › Bake, choose Bake Type **Combined** with every contribution on,
   Margin 16 px (Extend), and target *Image Textures*. With the objects from step 3 selected, click
   **Bake**.
   *Tip:* if floors show stretched mirror smears, untick *Glossy* and bake again. Glossy is
   view-dependent and doesn't belong in a lightmap.
8. **Denoise the bake.** Blender's bake doesn't run the render denoiser. In the *Compositing*
   workspace, wire **Image** (plan_bake) → **Denoise** (HDR on) → **Viewer**. Then save the Viewer
   Node result as `plan_bake.png` (16-bit) and open that file as an image.
9. **Wire the bake for export.** Give the baked objects one material that reads the bake through
   `UVMap_Bake`:

   ```python
   bake = bpy.data.materials.get("Baked") or bpy.data.materials.new("Baked")
   bake.use_nodes = True
   nt = bake.node_tree
   bsdf = nt.nodes["Principled BSDF"]
   tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = bpy.data.images["plan_bake.png"]
   uvn = nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map = "UVMap_Bake"
   nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
   nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
   for o in objs:
       o.data.materials.clear(); o.data.materials.append(bake)
   ```

10. **File › Export › glTF 2.0 (.glb)** with *+Y Up*, *UVs* on, *Materials: Export*, Images
    *JPEG* or *WebP*, and Draco optional (the app has the decoder). Export everything, including
    the `glass*` objects.

### 3 · Ship it

1. Copy the file to `public/models/baked/plan_A.glb`. Each GLB must stay under 4 MB (the budget
   script checks this).
2. Register it in `src/lib/baked.ts`:

   ```ts
   export const BAKED_PLANS = { A: { glb: "/models/baked/plan_A.glb", unitId: "unit_L19_A" } };
   ```

3. Open with `?baked=1&debug`. The console logs `[plan] baked …: N draws`. All static baked geometry
   is merged into one draw.

**Tower GLB.** Same contract: `UVMap_Bake`, with Base Color fed by the bake through a UV Map node.
`prepareTower` swaps those materials automatically when `USE_BAKED` is on, and the x-ray effect
keeps working.

---

## Room views

Interiors are **not** rendered in real time. Each room is a pre-rendered image drawn over the canvas.

```
click a room in the dollhouse
  → camera flies to the room's saved pose     1400 ms, power2.inOut   (CameraRig → roomPose)
  → cross-fade into the image                  900 ms                 (Crossfade, waits for the decode)
  → <RoomView roomId src type hotspots />
       type "still"  16:9 render, cover-fit, Ken Burns 1.00 → 1.06 over 20 s
       type "pano"   2:1 equirect on an inverted sphere: damped drag-to-look, vertical range ±60°
                     (less when zoomed out), wheel / pinch zoom
```

**Landing match.** The fly-in ends on exactly the camera the render was shot from: eye position,
target, and a 55° vertical FOV (`roomPose` in `src/lib/plan.ts`). For a still, the landing FOV is
also corrected for cover-fit: on a screen wider than 16:9 the image's top and bottom are cropped, so
the camera lands on the narrower FOV the image actually shows (`landingFov` in `src/data/roomViews.ts`).
A pano opens with its image centre straight ahead, at the camera's pitch and FOV. The last frame of
the flight and the first frame of the image therefore line up, so the dissolve reads as flying
into the room. If you move a camera in Blender, update `roomPose` to match, or the dissolve will jump.

**UI.** *Back to floor plan* sits top-left (Esc also works). The room name is bottom-left. ← / →
(buttons or keys) step through the residence's rooms and wrap around. Shift + ← / → turns inside a
pano. Hotspots are pulsing dots: hover shows the label, and a click opens the detail card. In a
pano, a click also eases the view onto the point and zooms in about 28%. Closing the card zooms back out.

**Preloading.** While a room is on screen, the previous and next rooms are decoded and uploaded to
the GPU, so the arrows never show a loading state. Everything else is evicted (a full-size render
is about 20 MB of VRAM with mips). In the plan, a room starts loading as soon as it's hovered or
focused, and the 1.4 s flight covers the rest.

### Placeholders

Until real renders are registered, every room shows a gradient image painted in code
(`src/lib/roomPlaceholder.ts`). It has the same aspect as the deliverable and a caption naming the
file that replaces it. A registered render that fails to load also falls back to its placeholder,
with a console warning.

### Export from Blender

| View | Rooms | Resolution | Aspect | Format |
|---|---|---|---|---|
| still | `primary`, `bath`, `bedroom2` | **2560 × 1440** | **16:9** | **sRGB JPG, quality 85**, under 1.5 MB |
| pano | `living`, `terrace` | **4096 × 2048** | **2:1 equirectangular** | **sRGB JPG, quality 85**, under 4 MB |

Which rooms are stills and which are panos is set by `type` in `src/data/roomViews.ts`.
`npm run build` rejects a file in a line folder that isn't exactly one of these sizes or is over its size cap.

1. **Cameras.** Every plan export (`await __exportPlanGLB()`, see [Baked lighting](#baked-lighting))
   contains one camera per room, `cam_<roomId>`, already on the fly-in pose, with custom properties
   `view`, `fov_y`, `width`, `height` and `file`. Use the same file you bake from, one per line.
   Pano cameras are level and face the pose's heading, because Blender's equirect camera puts its
   forward direction at the image centre.
2. **Colour.** Set Render › Color Management to Display **sRGB** and View **AgX** (or Filmic), with
   no Look. The app shows the JPG as-is, with no tone mapping, so what Blender displays is what
   buyers see. Don't use *Raw*, and avoid *Standard*, which clips highlights.
3. **Render every room.** In the *Scripting* tab (Blender 4.x; on 3.x use `d.cycles.panorama_type`):

   ```python
   import bpy, math, os
   scene = bpy.context.scene
   out = bpy.path.abspath("//renders/A")          # one folder per line
   s = scene.render.image_settings
   s.file_format, s.quality, s.color_mode = "JPEG", 85, "RGB"
   scene.render.resolution_percentage = 100
   for cam in [o for o in scene.objects if o.type == "CAMERA" and "view" in o]:
       d = cam.data
       if cam["view"] == "pano":
           d.type, d.panorama_type = "PANO", "EQUIRECTANGULAR"  # default ±90° / ±180° range
       else:
           d.type, d.sensor_fit, d.angle_y = "PERSP", "VERTICAL", math.radians(cam["fov_y"])
       d.clip_start = 0.05
       scene.render.resolution_x, scene.render.resolution_y = cam["width"], cam["height"]
       scene.camera = cam
       scene.render.filepath = os.path.join(out, cam["file"])
       bpy.ops.render.render(write_still=True)
   ```

   If your importer drops the custom properties, set them by hand from the table above
   (`fov_y` is 55).
4. **Framing.** Stills zoom 6% over 20 s and are cover-fitted, and a portrait phone shows only the
   middle third of a 16:9 image. Keep the subject near the centre. Hotspots that fall outside the
   visible crop are hidden automatically.

### Where the files go

```
public/renders/A/living.jpg      pano   4096×2048
public/renders/A/terrace.jpg     pano   4096×2048
public/renders/A/primary.jpg     still  2560×1440
public/renders/A/bath.jpg        still  2560×1440
public/renders/A/bedroom2.jpg    still  2560×1440
public/renders/B/…  C/…  D/…     same five names per line
```

Then register the line in `src/data/roomViews.ts`:

```ts
export const RENDER_SETS = { A: "/renders/A" };
// A line can borrow another's set until its own exists (its poses will be slightly off):
// export const RENDER_SETS = { A: "/renders/A", B: "/renders/A" };
```

Renders are per line because room depth follows the unit's area, so each line has its own camera
poses. `public/renders/` is excluded from the first-load budget, because images load one room at a
time.

**Hotspots** are in image space, so read them straight off the render: `u = x / width`,
`v = y / height`, measured from the top-left. The same rule applies to panos, where u = 0.5 is
straight ahead. Edit them per room in `src/data/roomViews.ts`.
