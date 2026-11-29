"use client";

/**
 * Low tier has no post-processing. With the composer off, something still has to draw the
 * scene: this pass renders straight to the screen at priority 1 (the composer's slot), and
 * moves ACES Filmic onto the renderer so the look holds without the ToneMapping effect.
 *
 * Rendering to screen with ACES compiles *different* shader variants than rendering into the
 * composer's buffer. <Precompile/> compiles both paths under the loader, so dropping to LOW never
 * stalls on shader compilation exactly when frames are already struggling.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import * as THREE from "three";
import { TIERS } from "@/lib/quality";
import { useExperience } from "@/store/experience";

export function DirectRender() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(
    () =>
      useExperience.subscribe(
        (s) => TIERS[s.quality].post,
        (post) => {
          // Composer path: renderer stays linear (ACES is an effect). Direct path: renderer applies it.
          gl.toneMapping = post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
        },
        { fireImmediately: true },
      ),
    [gl],
  );

  useFrame(() => {
    const s = useExperience.getState();
    if (TIERS[s.quality].post || s.viewScene === "room") return; // composer / RoomView own the frame
    gl.setRenderTarget(null);
    gl.render(scene, camera);
  }, 1);

  return null;
}
