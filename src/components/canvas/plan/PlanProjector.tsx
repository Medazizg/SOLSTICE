"use client";

/**
 * Projects each room's label anchor to screen space and writes the DOM label's transform
 * directly (bridge.roomLabelEls). Labels stay in LAYER 3 (HTML) — no drei <Html> inside the
 * canvas — and never cost a React render per frame.
 * Hidden labels (phones show only the selected room's) aren't moved, and an unchanged transform
 * isn't rewritten: every moved layer costs the compositor a re-layerize on the main thread.
 */
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { bridge } from "@/lib/bridge";
import { ROOM_ORDER, getPlanLayout, roomCenterWorld } from "@/lib/plan";
import { useExperience } from "@/store/experience";

const _v = new THREE.Vector3();

export function PlanProjector() {
  const size = useThree((s) => s.size);

  useFrame(({ camera }) => {
    const s = useExperience.getState();
    if (s.viewScene !== "plan") return;
    const layout = getPlanLayout(s.selectedId);
    for (const id of ROOM_ORDER) {
      const el = bridge.roomLabelEls[id];
      if (!el || el.getAttribute("aria-hidden") === "true") continue;
      // Float above furniture height; the terrace label sits lower (nothing tall out there).
      roomCenterWorld(layout, id, id === "terrace" ? 1.3 : 2.1, _v).project(camera);
      const x = (_v.x * 0.5 + 0.5) * size.width;
      const y = (-_v.y * 0.5 + 0.5) * size.height;
      const t = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      if (el.dataset.t !== t) {
        el.dataset.t = t;
        el.style.transform = t;
      }
    }
  });

  return null;
}
