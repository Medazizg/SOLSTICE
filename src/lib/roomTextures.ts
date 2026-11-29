/**
 * Room image pipeline: load → decode → (½-res on the low tier) → configure → GPU upload,
 * cached per src AND resolution. A room never cross-fades in until its promise resolves, so no
 * view pops in half-decoded, and the upload (gl.initTexture) happens before the swap frame.
 *
 * Preloading: while a room is on screen, its previous and next rooms are loaded and uploaded too,
 * so the arrows never wait. In the plan, a room is warmed as soon as it is hovered or focused, and
 * the 1.4 s fly-in covers the rest. Anything else is evicted (GPU + image) once a room shows:
 * full-size renders are ~20 MB of VRAM each with mips.
 */
import * as THREE from "three";
import { type RoomViewSpec, adjacentRoom, roomViewFor } from "@/data/roomViews";
import { useExperience } from "@/store/experience";
import type { RoomId } from "./plan";
import { TIERS } from "./quality";
import { makePlaceholderTexture, parsePlaceholder } from "./roomPlaceholder";
import { halveTexture } from "./textureScale";

let renderer: THREE.WebGLRenderer | null = null;
// Own manager: room prefetches must never re-open drei's boot loader progress.
const manager = new THREE.LoadingManager();
const loader = new THREE.TextureLoader(manager);
const cache = new Map<string, Promise<THREE.Texture>>();
const ready = new Map<string, THREE.Texture>();

const half = () => TIERS[useExperience.getState().quality].halfTextures;
const keyOf = (src: string, h: boolean) => `${src}|${h ? "half" : "full"}`;

export function setRoomRenderer(gl: THREE.WebGLRenderer | null): void {
  renderer = gl;
}

/** Yield to the browser first so painting a placeholder never lands inside a busy frame. */
const idle = () =>
  new Promise<void>((resolve) => {
    const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(() => resolve(), { timeout: 120 });
    else setTimeout(resolve, 0);
  });

function placeholderFor(spec: Pick<RoomViewSpec, "src" | "roomId" | "type">, h: boolean): THREE.Texture {
  const p = parsePlaceholder(spec.src);
  return makePlaceholderTexture(p?.line ?? "A", p?.roomId ?? spec.roomId, p?.type ?? spec.type, h);
}

export function loadRoomTexture(spec: Pick<RoomViewSpec, "src" | "roomId" | "type">): Promise<THREE.Texture> {
  const h = half();
  const key = keyOf(spec.src, h);
  let p = cache.get(key);
  if (p) return p;
  const generated = parsePlaceholder(spec.src) !== null;
  p = (
    generated
      ? idle().then(() => placeholderFor(spec, h))
      : loader
          .loadAsync(spec.src)
          .then((tex) => (h ? halveTexture(tex) : tex))
          .catch((err: unknown) => {
            // A registered render that is missing / broken must never leave a black room.
            console.warn(`[room] ${spec.src} failed to load — showing the placeholder`, err);
            return placeholderFor(spec, h);
          })
  ).then((tex) => {
    tex.colorSpace = THREE.SRGBColorSpace; // renders are display-referred sRGB
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = renderer ? Math.min(h ? 2 : 8, renderer.capabilities.getMaxAnisotropy()) : 4;
    tex.needsUpdate = true;
    if (renderer) renderer.initTexture(tex); // upload now, off the critical swap frame
    // Evicted while still loading (settleRoom moved on): don't resurrect it.
    if (cache.get(key) === p) ready.set(key, tex);
    return tex;
  });
  p.catch(() => cache.delete(key));
  cache.set(key, p);
  return p;
}

/** The texture for the current tier, or the other resolution while that one is loading. */
export function getLoadedTexture(src: string | undefined): THREE.Texture | null {
  if (!src) return null;
  const h = half();
  return ready.get(keyOf(src, h)) ?? ready.get(keyOf(src, !h)) ?? null;
}

/** Load (or reuse) a room's image for a unit. Resolves once it is decoded AND on the GPU. */
export function loadRoomView(unitId: string | null | undefined, roomId: RoomId | null | undefined): Promise<unknown> {
  return roomId ? loadRoomTexture(roomViewFor(unitId, roomId)) : Promise.resolve();
}

/**
 * A room is on screen: preload its neighbours and free everything else.
 * The current room and both neighbours stay resident, so ← / → are always instant.
 */
export function settleRoom(unitId: string | null | undefined, roomId: RoomId): void {
  const keep = new Set<string>();
  for (const id of [roomId, adjacentRoom(unitId, roomId, -1), adjacentRoom(unitId, roomId, 1)]) {
    const spec = roomViewFor(unitId, id);
    keep.add(spec.src);
    if (id !== roomId) void loadRoomTexture(spec).catch(() => undefined);
  }
  for (const key of [...cache.keys()]) {
    const src = key.slice(0, key.lastIndexOf("|"));
    if (keep.has(src)) continue;
    const tex = ready.get(key);
    cache.delete(key);
    ready.delete(key);
    if (tex) {
      tex.dispose(); // GPU memory
      (tex.image as { close?: () => void } | null)?.close?.(); // ImageBitmap backing store
    }
  }
}

/** Test hook: which room images are resident right now. */
export function residentRoomImages(): string[] {
  return [...ready.keys()];
}
