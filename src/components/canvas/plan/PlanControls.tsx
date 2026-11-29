"use client";

/**
 * Plan orbit input. Writes ONLY to the mutable orbit model (lib/planOrbit), never to the camera.
 *   one finger / mouse drag   orbit (yaw/polar), release = inertia from the last ~90 ms
 *   two fingers               pinch = zoom, and their midpoint pans across the floor
 *   wheel                     zoom
 * Room focus re-targets the orbit; CameraRig consumes it in useFrame.
 * touch-action on the canvas: `none` everywhere except the hero, where one-finger vertical
 * swipes must still scroll the page (that scroll drives the hero descent).
 */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import * as THREE from "three";
import { bridge } from "@/lib/bridge";
import { getPlanLayout, roomCenterWorld } from "@/lib/plan";
import { ZOOM_MAX, ZOOM_MIN, clampPolar, orbit, panBy } from "@/lib/planOrbit";
import { useExperience } from "@/store/experience";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const _v = new THREE.Vector3();

export function PlanControls() {
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let samples: { t: number; yaw: number; polar: number }[] = [];
    let pinch = 0;
    const mid = { x: 0, y: 0 };
    const midpoint = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
    };

    const live = () => {
      const s = useExperience.getState();
      return s.viewScene === "plan" && s.mode === "plan" && !bridge.planFlight; // no input mid-flight
    };
    const pinchDist = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    const down = (e: PointerEvent) => {
      if (!live() || e.button > 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      bridge.planDragPx = 0;
      if (pointers.size === 1) {
        orbit.dragging = true;
        orbit.yawVel = 0; // grabbing stops the spin, like a real turntable
        orbit.polarVel = 0;
        samples = [{ t: e.timeStamp, yaw: orbit.yaw, polar: orbit.polar }];
      } else if (pointers.size === 2) {
        pinch = pinchDist();
        const m = midpoint();
        if (m) Object.assign(mid, m);
        orbit.dragging = false; // a second finger turns the orbit into pan + zoom
        orbit.yawVel = 0;
        orbit.polarVel = 0;
      }
    };

    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      bridge.planDragPx += Math.abs(dx) + Math.abs(dy);
      if (pointers.size >= 2) {
        const d = pinchDist();
        if (pinch > 0 && d > 0) orbit.zoom = clamp(orbit.zoom * (pinch / d), ZOOM_MIN, ZOOM_MAX);
        pinch = d;
        const m = midpoint();
        if (m) {
          const layout = getPlanLayout(useExperience.getState().selectedId);
          panBy(m.x - mid.x, m.y - mid.y, el.clientHeight, layout.diag * 0.45);
          Object.assign(mid, m);
        }
        return;
      }
      if (!orbit.dragging) return; // lifting one of two fingers must not jump into an orbit
      const w = Math.max(1, el.clientWidth);
      const h = Math.max(1, el.clientHeight);
      orbit.yaw -= (dx / w) * Math.PI * 1.6;
      orbit.polar = clampPolar(orbit.polar - (dy / h) * Math.PI * 0.9);
      samples.push({ t: e.timeStamp, yaw: orbit.yaw, polar: orbit.polar });
      while (samples.length > 2 && e.timeStamp - (samples[0]?.t ?? 0) > 90) samples.shift();
    };

    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (pointers.size < 2) pinch = 0;
      if (pointers.size > 0 || !orbit.dragging) return;
      orbit.dragging = false;
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (!first || !last || e.timeStamp - last.t > 60) return; // paused before release → no fling
      const dt = (last.t - first.t) / 1000;
      if (dt < 0.008) return;
      orbit.yawVel = clamp((last.yaw - first.yaw) / dt, -5, 5);
      orbit.polarVel = clamp((last.polar - first.polar) / dt, -3, 3);
    };

    const wheel = (e: WheelEvent) => {
      if (!live()) return;
      e.preventDefault();
      orbit.zoom = clamp(orbit.zoom * Math.exp(e.deltaY * 0.0011), ZOOM_MIN, ZOOM_MAX);
    };

    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });

    // Plan + room own touch gestures; elsewhere vertical pans fall through to the page scroll.
    const unsubTouch = useExperience.subscribe(
      (s) => s.mode,
      (mode) => {
        el.style.touchAction = mode === "hero" ? "pan-y" : "none";
      },
      { fireImmediately: true },
    );

    // Room focus → retarget orbit (and tighten the radius).
    const unsubFocus = useExperience.subscribe(
      (s) => s.focusedRoomId,
      (id) => {
        const s = useExperience.getState();
        const layout = getPlanLayout(s.selectedId);
        if (id) {
          roomCenterWorld(layout, id, 0.6, _v);
          orbit.goal.copy(_v);
          const r = layout.rooms.find((rm) => rm.id === id);
          const span = r ? Math.hypot(r.x1 - r.x0, r.z1 - r.z0) : layout.diag;
          orbit.focus = clamp((span * 1.9) / layout.diag, 0.45, 0.8);
        } else {
          orbit.goal.copy(orbit.center);
          orbit.focus = 1;
        }
      },
    );

    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      unsubTouch();
      unsubFocus();
    };
  }, [gl]);

  return null;
}
