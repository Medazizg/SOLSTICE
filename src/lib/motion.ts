/**
 * Motion language: one set of tokens, used everywhere. Slow and heavy reads as expensive;
 * nothing in the app is snappy.
 *
 *   UI       cubic-bezier(0.22, 1, 0.36, 1), 400–600 ms     (CSS: `ease-lux duration-500`)
 *   Camera   power2.inOut, 1200–1800 ms                     (the loader push-in is the one 2.5 s move)
 *   Reveals  power4.out, 70 ms stagger between siblings
 *
 * prefers-reduced-motion: every duration goes through dur() → 0.01 s (CSS does the same in
 * globals.css), and auto-rotate / Ken Burns / idle drift switch off.
 */
import gsap from "gsap";
import { CustomEase } from "gsap/CustomEase";

gsap.registerPlugin(CustomEase);

export const EASE_UI_CSS = "cubic-bezier(0.22, 1, 0.36, 1)";
/** The exact UI bezier as a GSAP ease, so CSS and GSAP transitions move identically. */
export const EASE_UI = CustomEase.create("lux", "0.22,1,0.36,1");
export const EASE_CAMERA = "power2.inOut";
export const EASE_REVEAL = "power4.out";

export const DUR = {
  /** UI transitions: 400–600 ms. */
  ui: 0.5,
  uiSlow: 0.6,
  /** Camera flights: 1.2–1.8 s. */
  camera: 1.6,
  cameraNear: 1.2,
  cameraFar: 1.8,
  /** Loader dismissal: the veil fades while the camera pushes in from further back. */
  cameraIntro: 2.5,
  loaderFade: 0.9,
  /** Reveal (power4.out) of one element; siblings follow STAGGER apart. */
  reveal: 0.9,
  count: 0.9,
} as const;

/** Stagger between siblings in a reveal. */
export const STAGGER = 0.07;

let reduced = false;
export function setReducedMotion(v: boolean): void {
  reduced = v;
}
export function isReducedMotion(): boolean {
  return reduced;
}
/** Every duration in the app goes through here, so reduced motion collapses them to 0.01 s. */
export function dur(seconds: number): number {
  return reduced ? 0.01 : seconds;
}
