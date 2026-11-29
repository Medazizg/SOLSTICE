"use client";

/**
 * RoomView: draws a pre-rendered room image full-screen.
 *
 *   <RoomView roomId src type hotspots view? />
 *     type "still" → cover-fit 16:9 render on a screen quad, Ken Burns 1.0 → 1.06 over 20 s
 *     type "pano"  → equirectangular 360° render on an inverted sphere: damped drag-to-look,
 *                    limited vertical range, wheel / pinch zoom (input: RoomControls)
 *     view         → the render camera's pitch + vertical FOV, so a pano opens exactly where the
 *                    fly-in landed. Defaults to level at 55°.
 *
 * It renders its own scene/camera at useFrame priority 1.5 (after the composer, which is off in
 * rooms, and before the cross-fade overlay) with no tone mapping, so the render's pixels reach
 * the screen exactly as delivered. Hotspots are DOM nodes (LAYER 3) it positions every frame.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import type { Hotspot, RoomViewType } from "@/data/roomViews";
import { bridge } from "@/lib/bridge";
import { isReducedMotion } from "@/lib/motion";
import type { RoomId } from "@/lib/plan";
import { FOV_DEFAULT, dirFromUV, kenBurnsScale, look, lookDir, resetLook, stepLook } from "@/lib/roomLook";
import { getLoadedTexture, loadRoomTexture, setRoomRenderer } from "@/lib/roomTextures";
import { useExperience } from "@/store/experience";

export interface RoomViewProps {
  roomId: RoomId;
  src: string;
  type: RoomViewType;
  hotspots: Hotspot[];
  view?: { pitch: number; fov: number };
}

/** 1×1 stand-in so `map` is never null → swapping textures never changes the shader program. */
function makeBlankTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([10, 12, 16, 255]), 1, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const EDGE = 24; // px: still hotspots fade out this close to a cropped edge

export function RoomView({ roomId, src, type, hotspots, view }: RoomViewProps) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);

  const st = useMemo(() => {
    const blank = makeBlankTexture();
    const scene = new THREE.Scene();
    scene.name = "room_view"; // PerfProbe attributes its draw calls to the "room" pass
    scene.background = new THREE.Color("#0A0C10");

    const sphereGeo = new THREE.SphereGeometry(50, 96, 48);
    sphereGeo.scale(-1, 1, 1); // invert: we look at the inside, and the image is no longer mirrored
    const sphereMat = new THREE.MeshBasicMaterial({ map: blank, toneMapped: false, depthWrite: false });
    const sphere = new THREE.Mesh(sphereGeo, sphereMat);
    sphere.raycast = () => null;

    const quadMat = new THREE.MeshBasicMaterial({ map: blank, toneMapped: false, depthTest: false, depthWrite: false });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMat);
    quad.frustumCulled = false;
    quad.raycast = () => null;
    scene.add(sphere, quad);

    return {
      blank,
      scene,
      sphere,
      sphereMat,
      quad,
      quadMat,
      pano: new THREE.PerspectiveCamera(FOV_DEFAULT, 1, 0.1, 200),
      ortho: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      // Still UV transform (cover fit × Ken Burns), shared with the hotspot projection.
      repeat: new THREE.Vector2(1, 1),
      offset: new THREE.Vector2(0, 0),
      shown: false,
    };
  }, []);

  // Precompile both variants now, while the loader still covers the screen.
  useEffect(() => {
    setRoomRenderer(gl);
    void gl.compileAsync(st.scene, st.pano); // parallel where supported; used only after the loader
    return () => {
      setRoomRenderer(null);
      st.blank.dispose();
      st.sphere.geometry.dispose();
      st.sphereMat.dispose();
      st.quad.geometry.dispose();
      st.quadMat.dispose();
    };
  }, [gl, st]);

  const pitch = view?.pitch ?? 0;
  const fov = view?.fov ?? FOV_DEFAULT;
  const reset = () => resetLook(pitch, fov);

  // New room → open at the render camera's view; kick the load if it wasn't preloaded.
  useLayoutEffect(() => {
    reset();
    if (!getLoadedTexture(src)) void loadRoomTexture({ src, roomId, type }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, src, type, pitch, fov]);

  useFrame((_, rawDelta) => {
    const s = useExperience.getState();
    const shown = s.viewScene === "room";
    // Re-entering the same room from the plan starts it fresh (Ken Burns from 1.0, home view).
    if (shown && !st.shown) reset();
    st.shown = shown;
    if (!shown) return;
    const delta = Math.min(rawDelta, 0.1);
    const reduced = isReducedMotion();

    const tex = getLoadedTexture(src) ?? st.blank;
    bridge.roomType = type;
    const W = size.width;
    const H = size.height;

    if (type === "pano") {
      if (st.sphereMat.map !== tex) {
        st.sphereMat.map = tex;
        tex.repeat.set(1, 1);
        tex.offset.set(0, 0);
      }
      st.sphere.visible = true;
      st.quad.visible = false;
      stepLook(delta, reduced);
      st.pano.aspect = W / Math.max(1, H);
      st.pano.fov = look.fov;
      st.pano.updateProjectionMatrix();
      st.pano.position.set(0, 0, 0);
      st.pano.lookAt(lookDir(_d));
      st.pano.updateMatrixWorld();
    } else {
      if (st.quadMat.map !== tex) st.quadMat.map = tex;
      st.sphere.visible = false;
      st.quad.visible = true;
      // Only advance once the real image is up, so the zoom never starts on a blank frame.
      if (tex !== st.blank) look.kenBurns += delta;
      const img = tex.image as { width?: number; height?: number };
      const iw = img.width || W;
      const ih = img.height || H;
      // Cover fit × Ken Burns, about the image centre.
      const scale = Math.max(W / iw, H / ih) * kenBurnsScale(reduced);
      st.repeat.set(W / (iw * scale), H / (ih * scale));
      st.offset.set((1 - st.repeat.x) / 2, (1 - st.repeat.y) / 2);
      tex.repeat.copy(st.repeat);
      tex.offset.copy(st.offset);
    }

    gl.setRenderTarget(null);
    gl.render(st.scene, type === "pano" ? st.pano : st.ortho);

    // ── hotspots: image-UV → screen, written straight to the DOM (transform + opacity only) ──
    lookDir(_d);
    for (const h of hotspots) {
      const el = bridge.hotspotEls[h.id];
      if (!el) continue;
      let x: number;
      let y: number;
      let alpha = 1;
      if (type === "pano") {
        dirFromUV(h.u, h.v, _v);
        // Fade out towards the edge of view and hide behind the camera.
        alpha = THREE.MathUtils.smoothstep(_v.dot(_d), 0.25, 0.55);
        _v.multiplyScalar(10).project(st.pano);
        x = (_v.x * 0.5 + 0.5) * W;
        y = (-_v.y * 0.5 + 0.5) * H;
      } else {
        x = ((h.u - st.offset.x) / st.repeat.x) * W;
        y = (1 - (1 - h.v - st.offset.y) / st.repeat.y) * H;
        // Portrait screens crop a 16:9 still hard: hide points that fell off the edge.
        const inset = Math.min(x, W - x, y, H - y);
        alpha = THREE.MathUtils.smoothstep(inset, 0, EDGE);
      }
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      el.style.opacity = alpha.toFixed(3);
      el.style.pointerEvents = alpha > 0.3 ? "" : "none";
    }
  }, 1.5);

  return null;
}
