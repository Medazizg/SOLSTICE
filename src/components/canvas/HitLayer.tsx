"use client";

/**
 * LAYER 2 — hit meshes. One invisible plane per unit, named exactly like the GLB nodes
 * (unit_L19_A). material.visible=false → the renderer skips them (0 draw calls) while
 * three's raycaster still tests them (it never checks visibility).
 */
import { type ThreeEvent, useFrame } from "@react-three/fiber";
import * as easing from "maath/easing";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { isTouchPress } from "@/lib/bridge";
import { createHighlight } from "@/lib/highlight";
import { allUnitFrames, unitFrameById, useLayoutVersion } from "@/lib/layout";
import { isReducedMotion } from "@/lib/motion";
import { useExperience } from "@/store/experience";

const hitMaterial = new THREE.MeshBasicMaterial({ visible: false, side: THREE.FrontSide });

/** Raycasting ignores visibility, so every handler checks the rendered scene first. */
const towerLive = () => {
  const s = useExperience.getState();
  return s.loaderDone && s.viewScene === "tower" && (s.mode === "hero" || s.mode === "facade");
};

export function HitLayer() {
  // Frames come from the procedural layout or, once loaded, from the GLB's own unit nodes.
  const layoutVersion = useLayoutVersion();
  const frames = useMemo(() => allUnitFrames(), [layoutVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // 1×1 plane scaled per unit: X spans the full outer balcony edge (2·(HALF+depth)) so adjacent
  // faces overlap at the corners — no dead diagonal strip; Y is the unit's own height.
  const hitGeometry = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const hl = useMemo(() => createHighlight(1, 1, { fill: 0.1, tick: 1.4 }), []);

  const highlight = useRef<THREE.Mesh>(null);
  const lastFace = useRef<string | null>(null);
  const targetPos = useMemo(() => new THREE.Vector3(), []);

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!towerLive()) return; // let the event fall through untouched
    if (e.pointerType !== "mouse") return; // a finger crossing the tower is not a hover
    e.stopPropagation(); // nearest plane only
    useExperience.getState().setHovered(e.object.name);
  };
  const onOut = (e: ThreeEvent<PointerEvent>) => {
    if (e.pointerType !== "mouse") return; // touch "hover" is the tapped preview: keep it
    const s = useExperience.getState();
    if (s.hoveredId === e.object.name) s.setHovered(null);
  };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (!towerLive()) return;
    e.stopPropagation();
    const s = useExperience.getState();
    const id = e.object.name;
    if (e.delta > 10) return; // the end of a drag, not a tap
    // Touch has no hover: the first tap selects the unit and shows its card (hero and façade
    // alike); a second tap on the same unit confirms and flies there.
    if (isTouchPress() && s.hoveredId !== id && id !== s.selectedId) {
      s.setHovered(id);
      return;
    }
    s.setHovered(null);
    s.send({ type: "SELECT_UNIT", id });
  };

  useFrame((_, delta) => {
    const mesh = highlight.current;
    if (!mesh) return;
    const s = useExperience.getState();
    const id = s.hoveredId && s.hoveredId !== s.selectedId ? s.hoveredId : null;
    const f = id ? unitFrameById(id) : null;
    const reduced = isReducedMotion();
    if (f) {
      targetPos.copy(f.center).addScaledVector(f.normal, 0.03);
      if (lastFace.current !== f.line || hl.uniforms.uOpacity.value < 0.02) {
        // Different façade: jump (gliding around a corner would cut through the tower).
        mesh.position.copy(targetPos);
        mesh.rotation.y = f.rotY;
        mesh.scale.set(f.width, f.height, 1);
        lastFace.current = f.line;
      }
      easing.damp3(mesh.position, targetPos, reduced ? 0.001 : 0.09, delta);
      easing.damp3(mesh.scale, [f.width, f.height, 1], reduced ? 0.001 : 0.09, delta);
      hl.uniforms.uSize.value.set(mesh.scale.x, mesh.scale.y); // line widths stay in metres
    }
    easing.damp(hl.uniforms.uOpacity, "value", f ? 1 : 0, reduced ? 0.001 : 0.12, delta);
    mesh.visible = hl.uniforms.uOpacity.value > 0.003;
  });

  return (
    <>
      <group name="hit_layer" onPointerMove={onMove} onPointerOut={onOut} onClick={onClick}>
        {frames.map((f) => (
          <mesh
            key={`${f.floor}${f.line}`}
            name={`unit_L${String(f.floor).padStart(2, "0")}_${f.line}`}
            geometry={hitGeometry}
            material={hitMaterial}
            position={f.center}
            rotation-y={f.rotY}
            scale={[f.width + f.depth * 2 + 0.1, f.height, 1]}
          />
        ))}
      </group>
      <mesh ref={highlight} raycast={() => null} renderOrder={10} visible={false} material={hl.material}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </>
  );
}
