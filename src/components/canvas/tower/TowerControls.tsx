"use client";

/**
 * Façade input (a residence is selected, the tower is on screen). Writes ONLY to the mutable
 * towerGesture model; CameraRig applies it on top of the framed pose.
 *   one finger / mouse drag   orbit around the tower (horizontal), raise / lower the eye (vertical)
 *   two fingers               pinch = zoom, and their midpoint pans
 *   wheel                     zoom
 * A tap is still a tap: HitLayer ignores clicks whose pointer travelled more than 10 px.
 * The canvas is `touch-action: none` here (PlanControls owns that switch), so the browser never
 * scrolls or zooms the page under these gestures.
 */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { clampGesture, resetGesture, towerGesture as g } from "@/lib/towerGesture";
import { useExperience } from "@/store/experience";

export function TowerControls() {
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let samples: { t: number; theta: number }[] = [];
    let pinch = 0;
    const mid = { x: 0, y: 0 };
    const pair = () => [...pointers.values()];

    const live = () => {
      const s = useExperience.getState();
      return s.loaderDone && s.mode === "facade" && s.viewScene === "tower" && !s.availabilityOpen;
    };

    const down = (e: PointerEvent) => {
      if (!live() || e.button > 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        g.dragging = true;
        g.thetaVel = 0;
        samples = [{ t: e.timeStamp, theta: g.theta }];
      } else if (pointers.size === 2) {
        const [a, b] = pair();
        if (a && b) {
          pinch = Math.hypot(a.x - b.x, a.y - b.y);
          Object.assign(mid, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        }
        g.dragging = false; // second finger: orbit becomes pan + zoom
        g.thetaVel = 0;
      }
    };

    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      const h = Math.max(1, el.clientHeight);
      const w = Math.max(1, el.clientWidth);
      if (pointers.size >= 2) {
        const [a, b] = pair();
        if (!a || !b) return;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0 && d > 0) g.zoom *= pinch / d;
        pinch = d;
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        // Drag the building with the fingers: content follows the midpoint.
        g.panX -= ((m.x - mid.x) / h) * 0.9;
        g.panY += ((m.y - mid.y) / h) * 0.9;
        Object.assign(mid, m);
        clampGesture();
        return;
      }
      if (!g.dragging) return; // lifting one of two fingers must not jump into an orbit
      g.theta -= (dx / w) * Math.PI * 0.9;
      g.lift += (dy / h) * 0.8;
      clampGesture();
      samples.push({ t: e.timeStamp, theta: g.theta });
      while (samples.length > 2 && e.timeStamp - (samples[0]?.t ?? 0) > 90) samples.shift();
    };

    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (pointers.size < 2) pinch = 0;
      if (pointers.size > 0 || !g.dragging) return;
      g.dragging = false;
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (!first || !last || e.timeStamp - last.t > 60) return; // paused before release: no fling
      const dt = (last.t - first.t) / 1000;
      if (dt >= 0.008) g.thetaVel = Math.max(-3, Math.min(3, (last.theta - first.theta) / dt));
    };

    const wheel = (e: WheelEvent) => {
      if (!live()) return;
      e.preventDefault();
      g.zoom *= Math.exp(e.deltaY * 0.0011);
      clampGesture();
    };

    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    // Every navigation lands framed: a new residence, back to the hero, into the plan.
    const unsub = useExperience.subscribe((s) => s.transitionId, () => {
      pointers.clear();
      resetGesture();
    });

    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      unsub();
      resetGesture();
    };
  }, [gl]);

  return null;
}
