"use client";

/**
 * Runtime budget guard + measurement: draw calls < 120, tris < 500k.
 *
 * Counts a WHOLE frame — same accounting as r3f-perf: gl.info is reset in an R3F global
 * pre-frame effect and read in the post-frame effect, so the shadow pass, scene, every post
 * pass, the room view and the cross-fade overlay are all included. A per-pass breakdown is
 * collected by wrapping gl.render / gl.shadowMap.render. Logs an error in dev when over budget;
 * `?debug` shows the HUD and exposes window.__perfSample().
 */
import { addAfterEffect, addEffect, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type * as THREE from "three";
import { bridge } from "@/lib/bridge";
import { BUDGET } from "@/lib/budget";
import { DEBUG } from "@/lib/debug";

type Bucket = "scene" | "post" | "room" | "overlay" | "shadow";

export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const mainScene = useThree((s) => s.scene);

  useEffect(() => {
    gl.info.autoReset = false; // several render() calls per frame — count them all
    const counts: Record<Bucket, number> = { scene: 0, post: 0, room: 0, overlay: 0, shadow: 0 };
    // Totals come from our own render() deltas, never from gl.info after the frame: other
    // tools (r3f-perf) reset gl.info in their own frame hooks and would zero our reading.
    let tris = 0;
    const bucketOf = (scene: THREE.Object3D): Bucket =>
      scene === mainScene ? "scene" : scene.name === "room_view" ? "room" : scene.name === "crossfade_overlay" ? "overlay" : "post";

    // Attribute draw calls to passes. Shadow calls happen inside the main scene's render(),
    // so they are measured separately and subtracted from "scene".
    const render = gl.render.bind(gl);
    gl.render = (scene, camera) => {
      const before = gl.info.render.calls;
      const beforeTris = gl.info.render.triangles;
      render(scene, camera);
      counts[bucketOf(scene)] += gl.info.render.calls - before;
      tris += gl.info.render.triangles - beforeTris;
    };
    const shadowRender = gl.shadowMap.render.bind(gl.shadowMap);
    gl.shadowMap.render = (lights, scene, camera) => {
      const before = gl.info.render.calls;
      shadowRender(lights, scene, camera);
      counts.shadow += gl.info.render.calls - before;
    };

    let last = performance.now();
    let frames = 0;
    let acc = 0;
    let warned = false;
    const offBefore = addEffect(() => {
      gl.info.reset();
      counts.scene = counts.post = counts.room = counts.overlay = counts.shadow = 0;
      tris = 0;
    });
    const offAfter = addAfterEffect(() => {
      const calls = counts.scene + counts.post + counts.room + counts.overlay; // scene already includes shadow
      const triangles = tris;
      const p = bridge.perf;
      p.calls = calls;
      p.triangles = triangles;
      p.dpr = gl.getPixelRatio();
      p.breakdown = { ...counts, scene: counts.scene - counts.shadow };
      const now = performance.now();
      acc += now - last;
      last = now;
      frames++;
      if (acc >= 500) {
        p.fps = Math.round((frames * 1000) / acc);
        frames = 0;
        acc = 0;
        if (!warned && process.env.NODE_ENV !== "production" && (calls > BUDGET.drawCalls || triangles > BUDGET.triangles)) {
          warned = true;
          console.error(`[budget] EXCEEDED — draw calls ${calls}/${BUDGET.drawCalls}, tris ${triangles}/${BUDGET.triangles}`);
        }
      }
    });

    if (DEBUG) {
      (window as unknown as { __perfSample: () => unknown }).__perfSample = () => ({
        ...bridge.perf,
        breakdown: { ...bridge.perf.breakdown },
        memory: { geometries: gl.info.memory.geometries, textures: gl.info.memory.textures },
        programs: gl.info.programs?.length ?? 0,
        glb: bridge.glbStats,
      });
    }

    return () => {
      offBefore();
      offAfter();
      gl.render = render;
      gl.shadowMap.render = shadowRender;
      gl.info.autoReset = true;
    };
  }, [gl, mainScene]);

  return null;
}
