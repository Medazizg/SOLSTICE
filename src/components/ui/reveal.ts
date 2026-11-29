import gsap from "gsap";
import { DUR, EASE_REVEAL, EASE_UI, STAGGER, dur } from "@/lib/motion";

/** Staggered group reveal (70ms/child, power4.out). Animates transform + opacity only. */
export function revealIn(root: HTMLElement | null, delay = 0): gsap.core.Tween | null {
  if (!root) return null;
  const items = root.querySelectorAll<HTMLElement>("[data-reveal]");
  if (items.length === 0) return null;
  return gsap.fromTo(
    items,
    { autoAlpha: 0, y: 18 },
    { autoAlpha: 1, y: 0, duration: dur(DUR.reveal), ease: EASE_REVEAL, stagger: dur(STAGGER), delay: dur(delay), overwrite: true },
  );
}

/** Exit: the UI curve over 500 ms, same 70 ms sibling stagger. Unhurried, never a cut. */
export function revealOut(root: HTMLElement | null): gsap.core.Tween | null {
  if (!root) return null;
  const items = root.querySelectorAll<HTMLElement>("[data-reveal]");
  if (items.length === 0) return null;
  return gsap.to(items, { autoAlpha: 0, y: -10, duration: dur(DUR.ui), ease: EASE_UI, stagger: dur(STAGGER), overwrite: true });
}
