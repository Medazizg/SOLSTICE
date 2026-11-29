"use client";

/**
 * Replaces drei's <Preload all />, which compiles every program synchronously. On real devices
 * that is the single biggest main-thread cost of the boot: three blocks in WebGLProgram's first
 * use until the driver has compiled and linked (2.2 s measured on desktop D3D11, more on phones).
 *
 * Here, under the loader:
 *   1. every texture in the scene is uploaded (gl.initTexture), hidden objects included
 *   2. every program is compiled for BOTH render paths, via gl.compileAsync, which uses
 *      KHR_parallel_shader_compile: the driver compiles on its own threads and the page stays
 *      responsive (no long task). Without the extension it degrades to the old synchronous cost.
 *        · composer path: linear half-float target, no renderer tone mapping (HIGH / MEDIUM)
 *        · direct path:   screen, ACES on the renderer (LOW, see DirectRender)
 *   3. until all of it resolves, the clock does NOT advance R3F (bridge.precompiling), because
 *      rendering a program before it is ready would block on it all the same.
 * ReadySignal then counts real frames, and the loader dismisses.
 */
import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import * as THREE from "three";
import { bridge } from "@/lib/bridge";
import { DEBUG } from "@/lib/debug";

/**
 * Post-processing materials live inside the composer, not the scene. Collect every ShaderMaterial
 * reachable from its passes (bloom's luminance / down / up-sampling, the merged effect material)
 * and compile each on a throwaway full-screen quad, with the render-target state it runs under:
 * internal passes into linear targets, the final effect pass to the screen.
 */
function composerJobs(gl: THREE.WebGLRenderer, composer: unknown): Promise<unknown>[] {
  const passes = (composer as { passes?: object[] } | null)?.passes;
  if (!passes?.length) return [];
  const seen = new Set<unknown>();
  const internal = new Set<THREE.ShaderMaterial>();
  const final = new Set<THREE.ShaderMaterial>();
  const walk = (o: unknown, depth: number, out: Set<THREE.ShaderMaterial>) => {
    if (!o || typeof o !== "object" || seen.has(o) || depth > 4) return;
    seen.add(o);
    if ((o as THREE.ShaderMaterial).isShaderMaterial) {
      out.add(o as THREE.ShaderMaterial);
      return;
    }
    if ((o as THREE.Object3D).isObject3D || (o as THREE.Texture).isTexture || ArrayBuffer.isView(o)) return;
    for (const v of Object.values(o)) walk(v, depth + 1, out);
  };
  passes.forEach((pass, i) => {
    (pass as { recompile?: () => void }).recompile?.(); // EffectPass: assemble its shader now
    const fsm = (pass as { fullscreenMaterial?: THREE.ShaderMaterial }).fullscreenMaterial;
    const last = i === passes.length - 1;
    if (fsm?.isShaderMaterial) {
      seen.add(fsm);
      (last ? final : internal).add(fsm);
    }
    walk(pass, 0, internal);
  });
  const quad = new THREE.PlaneGeometry(2, 2);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const linear = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const run = (mats: Set<THREE.ShaderMaterial>, target: THREE.WebGLRenderTarget | null) => {
    if (!mats.size) return null;
    const s = new THREE.Scene();
    for (const m of mats) s.add(new THREE.Mesh(quad, m));
    gl.setRenderTarget(target);
    return gl.compileAsync(s, cam);
  };
  const jobs = [run(internal, linear), run(final, null)].filter(Boolean) as Promise<unknown>[];
  void Promise.allSettled(jobs).then(() => {
    quad.dispose();
    linear.dispose();
  });
  return jobs;
}

function uploadTextures(gl: THREE.WebGLRenderer, scene: THREE.Object3D): number {
  let n = 0;
  scene.traverse((o) => {
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      for (const v of Object.values(m)) {
        if (v && (v as THREE.Texture).isTexture && !(v as THREE.Texture).isRenderTargetTexture) {
          gl.initTexture(v as THREE.Texture);
          n++;
        }
      }
    }
  });
  return n;
}

export function Precompile() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useLayoutEffect(() => {
    bridge.precompiling = true;
    const t0 = performance.now();
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    const textures = uploadTextures(gl, scene);

    const prevTarget = gl.getRenderTarget();
    const prevToneMapping = gl.toneMapping;
    // Composer path: what the EffectComposer renders the scene into.
    const linear = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    gl.setRenderTarget(linear);
    gl.toneMapping = THREE.NoToneMapping;
    const composerPath = gl.compileAsync(scene, camera);
    // Direct path (LOW tier): straight to the screen with ACES on the renderer.
    gl.setRenderTarget(null);
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    const directPath = gl.compileAsync(scene, camera);
    gl.setRenderTarget(prevTarget);
    gl.toneMapping = prevToneMapping;
    for (const o of hidden) o.visible = false;

    let alive = true;
    // The composer adds its passes a beat after mount: collect them on the next tick (the clock is
    // held, so nothing renders in between).
    let postJobs = 0;
    const postPath = new Promise<unknown>((resolve) => {
      window.setTimeout(() => {
        const target = gl.getRenderTarget();
        const tm = gl.toneMapping;
        gl.toneMapping = THREE.NoToneMapping;
        const jobs = composerJobs(gl, bridge.composer);
        postJobs = jobs.length;
        gl.setRenderTarget(target);
        gl.toneMapping = tm;
        Promise.allSettled(jobs).then(resolve);
      }, 0);
    });
    Promise.all([composerPath, directPath, postPath])
      .catch((err) => console.warn("[precompile] async compile failed; continuing", err))
      .finally(() => {
        linear.dispose();
        if (!alive) return;
        bridge.precompiling = false;
        if (DEBUG) (window as unknown as { __precompiled: number }).__precompiled = gl.info.programs?.length ?? 0;
        bridge.perf.prewarm = { materials: textures, ms: Math.round(performance.now() - t0) };
        if (DEBUG) console.info(`[precompile] ${textures} textures, programs ready in ${Math.round(performance.now() - t0)} ms, ${postJobs} post-processing batches (${gl.extensions.has("KHR_parallel_shader_compile") ? "parallel" : "serial"})`);
      });
    return () => {
      alive = false;
      bridge.precompiling = false;
    };
  }, [gl, scene, camera]);

  return null;
}
