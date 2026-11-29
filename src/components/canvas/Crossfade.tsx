"use client";

/**
 * True cross-dissolve between WebGL scenes (facade ↔ plan ↔ room). Never a hard cut.
 *
 *   requestCrossfade(scene, roomId, ready?)  — waits for `ready` (e.g. an image decode), then:
 *   useFrame priority 2 (AFTER everything has drawn the outgoing frame):
 *     1. GPU-copy the canvas into a FramebufferTexture  (copyTexSubImage2D — no CPU readback)
 *     2. flip viewScene/viewRoomId → next frame renders the incoming scene
 *     3. draw the snapshot full-screen on top, opacity 1 → 0 over 900ms (GSAP proxy)
 *
 * The snapshot holds final display-referred pixels, so the overlay shader passes them through
 * untouched (no tone mapping, no colour-space conversion).
 */
import { useFrame, useThree } from "@react-three/fiber";
import gsap from "gsap";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { DEBUG } from "@/lib/debug";
import { EASE_CAMERA, dur } from "@/lib/motion";
import type { RoomId } from "@/lib/plan";
import { requestPlanAssets } from "@/lib/planAssets";
import { loadRoomView } from "@/lib/roomTextures";
import { type ViewScene, sceneForMode, useExperience } from "@/store/experience";

export const CROSSFADE_S = 0.9;

interface Pending {
  scene: ViewScene;
  roomId: RoomId | null;
}

const queue = { pending: null as Pending | null, token: 0 };

/**
 * Ask for a dissolve to `scene`. If `ready` is given, the outgoing frame stays on screen
 * (fully interactive) until it resolves; superseded requests are dropped.
 */
export function requestCrossfade(scene: ViewScene, roomId: RoomId | null, ready?: Promise<unknown>): void {
  const token = ++queue.token;
  if (!ready) {
    queue.pending = { scene, roomId };
    return;
  }
  queue.pending = null;
  const slow = setTimeout(() => token === queue.token && useExperience.getState().setViewLoading(true), 250);
  ready
    .catch((err) => console.error("[crossfade] view failed to load — showing anyway", err))
    .finally(() => {
      clearTimeout(slow);
      if (token === queue.token) queue.pending = { scene, roomId };
    });
}

type TraceRow = [t: number, opacity: number, view: ViewScene];

export function Crossfade() {
  const gl = useThree((s) => s.gl);

  const st = useMemo(() => {
    const uniforms = { uTex: { value: null as THREE.Texture | null }, uOpacity: { value: 0 } };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTex;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() { gl_FragColor = vec4(texture2D(uTex, vUv).rgb, uOpacity); }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.name = "crossfade_overlay"; // PerfProbe bucket
    scene.add(quad);
    return {
      scene,
      camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      uniforms,
      material,
      quad,
      tex: null as THREE.FramebufferTexture | null,
      size: new THREE.Vector2(),
      trace: [] as TraceRow[],
    };
  }, []);

  useEffect(() => {
    void gl.compileAsync(st.scene, st.camera); // compile now (off the main thread where supported), not on the first dissolve
    if (DEBUG) (window as unknown as { __xfade: TraceRow[] }).__xfade = st.trace;
    const unsub = useExperience.subscribe(
      (s) => s.transitionId,
      () => {
        const s = useExperience.getState();
        // flythrough: CameraRig requests the dissolve itself once the flight lands.
        if (s.transition !== "crossfade") return;
        const scene = sceneForMode(s.mode);
        if (scene === s.viewScene && scene !== "room") return; // already there (e.g. aborted fly-in)
        // Rooms wait for their image; the plan waits for its lazily-loaded chunk + textures + shaders.
        const ready = scene === "room" ? loadRoomView(s.selectedId, s.roomId) : scene === "plan" ? requestPlanAssets() : undefined;
        requestCrossfade(scene, s.roomId, ready);
      },
    );
    return () => {
      unsub();
      gsap.killTweensOf(st.uniforms.uOpacity);
      st.tex?.dispose();
      st.material.dispose();
      st.quad.geometry.dispose();
    };
  }, [gl, st]);

  // Priority 2: runs after the composer (1) and RoomView (1.5) have drawn this frame.
  useFrame((state) => {
    const op = st.uniforms.uOpacity.value;
    if (op > 0.002 && st.tex) {
      const autoClear = gl.autoClear;
      gl.autoClear = false;
      gl.setRenderTarget(null);
      gl.render(st.scene, st.camera);
      gl.autoClear = autoClear;
    }
    if (DEBUG && (op > 0.002 || queue.pending)) {
      st.trace.push([state.clock.elapsedTime, op, useExperience.getState().viewScene]);
      if (st.trace.length > 600) st.trace.splice(0, 200);
    }

    const next = queue.pending;
    if (!next) return;
    queue.pending = null;
    // Snapshot exactly what is on screen now (incl. any dissolve still in flight).
    gl.getDrawingBufferSize(st.size);
    if (!st.tex || st.tex.image.width !== st.size.x || st.tex.image.height !== st.size.y) {
      st.tex?.dispose();
      st.tex = new THREE.FramebufferTexture(st.size.x, st.size.y);
      // Canvas is alpha:false (RGB): an RGBA target is an invalid copy destination, and three
      // has no sized mapping for RGBFormat, so name the sized format explicitly.
      st.tex.format = THREE.RGBFormat;
      st.tex.internalFormat = "RGB8";
    }
    gl.setRenderTarget(null);
    gl.copyFramebufferToTexture(st.tex);
    st.uniforms.uTex.value = st.tex;

    useExperience.getState().setViewScene(next.scene, next.roomId);
    st.uniforms.uOpacity.value = 1;
    gsap.to(st.uniforms.uOpacity, { value: 0, duration: dur(CROSSFADE_S), ease: EASE_CAMERA, overwrite: true });
  }, 2);

  return null;
}
