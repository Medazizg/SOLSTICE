"use client";

import { useFrame } from "@react-three/fiber";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { type BloomEffect, type EffectComposer as Composer, type ToneMappingEffect, ToneMappingMode, type VignetteEffect } from "postprocessing";
import { useCallback, useRef } from "react";
import { bridge } from "@/lib/bridge";
import { TIERS } from "@/lib/quality";
import { useExperience } from "@/store/experience";

/**
 * Grade: Bloom (HDR, before tone mapping) → tone mapping (exposure read from
 * gl.toneMappingExposure, set per view by Lighting) → soft vignette → sRGB output.
 * Tower: ACES Filmic (the dusk grade). Plan: Khronos PBR Neutral — ACES desaturates and
 * compresses bright colours, which turned the honey oak cream and merged every pale material into
 * the walls; Neutral keeps base colours true. Switching mode recompiles one small effect shader,
 * once per mode (cached after). The composer
 * disables renderer tone mapping, so ACES lives here. Off on the low tier (DirectRender takes over)
 * and in rooms (RoomView draws finished renders).
 *
 * Bloom is meant for emissive surfaces only: threshold 0.85 is chosen to sit above lit diffuse
 * surfaces in linear HDR, while emissives are authored well above it (tower window glow). Very
 * subtle: intensity 0.35.
 *
 * Plan (high-key scale model): bloom and vignette are faded out through their blend opacity, a
 * uniform, so the passes are never rebuilt. Near-white walls sit above any bloom threshold and
 * would haze over, a vignette would grey the corners, and both would write into the transparent
 * background that lets the CSS gradient show through.
 */
export function Effects() {
  const tier = TIERS[useExperience((s) => s.quality)];
  const enabled = useExperience((s) => s.viewScene !== "room" && TIERS[s.quality].post);
  const bloom = useRef<BloomEffect>(null);
  const vignette = useRef<VignetteEffect>(null);
  const tone = useRef<ToneMappingEffect>(null);
  const warmed = useRef(false);
  const ref = useCallback((c: Composer | null) => {
    bridge.composer = c; // <Precompile/> compiles its pass materials off the main thread
  }, []);

  useFrame(() => {
    const st = useExperience.getState();
    // Under the loader, render one frame in Neutral so both tone-mapping programs are compiled
    // before anyone can open the plan (no compile hitch on the first façade → plan dissolve).
    if (!st.loaderDone && !warmed.current && tone.current) {
      warmed.current = true;
      tone.current.mode = ToneMappingMode.NEUTRAL;
      return;
    }
    const plan = st.viewScene === "plan";
    const o = plan ? 0 : 1;
    if (bloom.current) bloom.current.blendMode.opacity.value = o;
    if (vignette.current) vignette.current.blendMode.opacity.value = o;
    const mode = plan ? ToneMappingMode.NEUTRAL : ToneMappingMode.ACES_FILMIC;
    if (tone.current && tone.current.mode !== mode) tone.current.mode = mode;
  });

  return (
    <EffectComposer ref={ref} enabled={enabled} multisampling={tier.msaa} enableNormalPass={false}>
      <Bloom ref={bloom} mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.1} intensity={0.35} radius={0.72} resolutionScale={tier.bloomScale} levels={tier.bloomLevels} />
      <ToneMapping ref={tone} mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette ref={vignette} offset={0.32} darkness={0.62} />
    </EffectComposer>
  );
}
