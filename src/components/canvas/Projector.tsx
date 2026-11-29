"use client";

/**
 * Projects the hovered unit's anchor to screen space and writes the hover card's transform
 * directly (bridge.hoverCardEl) — 0 React renders per frame, transform-only per the CSS law.
 */
import { useFrame, useThree } from "@react-three/fiber";
import * as easing from "maath/easing";
import { useMemo } from "react";
import * as THREE from "three";
import { bridge } from "@/lib/bridge";
import { unitFrameById } from "@/lib/layout";
import { isReducedMotion } from "@/lib/motion";
import { useExperience } from "@/store/experience";

const CARD_W = 292;
const CARD_H = 196;
const GUTTER = 16;

export function Projector() {
  const size = useThree((s) => s.size);
  const st = useMemo(
    () => ({ world: new THREE.Vector3(), screen: new THREE.Vector2(), target: new THREE.Vector2(), placed: false }),
    [],
  );

  useFrame(({ camera }, delta) => {
    const el = bridge.hoverCardEl;
    if (!el) return;
    const id = useExperience.getState().hoveredId;
    const f = id ? unitFrameById(id) : null;
    if (!f) {
      st.placed = false; // next hover appears in place instead of gliding in from the last one
      return;
    }

    // Anchor: the unit's upper edge, a third of the way along the façade.
    st.world.copy(f.center).addScaledVector(f.tangent, f.width * 0.32).setY(f.center.y + f.height * 0.5);
    st.world.project(camera);
    let x = (st.world.x * 0.5 + 0.5) * size.width + 28;
    let y = (-st.world.y * 0.5 + 0.5) * size.height - CARD_H - 18;
    if (x + CARD_W > size.width - GUTTER) x = x - CARD_W - 56; // flip to the left of the anchor
    x = THREE.MathUtils.clamp(x, GUTTER, Math.max(GUTTER, size.width - CARD_W - GUTTER));
    y = THREE.MathUtils.clamp(y, 88, Math.max(88, size.height - CARD_H - GUTTER));
    st.target.set(x, y);

    if (!st.placed) {
      st.screen.copy(st.target);
      st.placed = true;
    }
    // Card trails the anchor by ~80ms: reads as weight, not lag.
    easing.damp2(st.screen, st.target, isReducedMotion() ? 0.001 : 0.08, delta);
    el.style.transform = `translate3d(${st.screen.x.toFixed(1)}px, ${st.screen.y.toFixed(1)}px, 0)`;
  });

  return null;
}
