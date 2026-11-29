/**
 * THE frame clock. Exactly one requestAnimationFrame exists in the app: GSAP's ticker.
 * Per tick, in order: GSAP tweens (camera proxies) → Lenis.raf (scroll) → R3F advance (render).
 * Lenis is the first subscriber and owns scroll; R3F runs with frameloop="never" and is
 * advanced from here, so camera reads always see this frame's tween + scroll values.
 */
import gsap from "gsap";
import Lenis from "lenis";
import { bridge } from "./bridge";

type FrameFn = (timeSeconds: number, deltaMs: number) => void;

let lenis: Lenis | null = null;
const subscribers = new Set<FrameFn>();
let started = false;

function tick(time: number, deltaMs: number): void {
  lenis?.raf(time * 1000);
  for (const fn of subscribers) fn(time, deltaMs);
}

export function startClock(): Lenis {
  if (!lenis) {
    lenis = new Lenis({
      autoRaf: false, // Lenis must not spin its own rAF — the shared ticker drives it.
      duration: 1.4,
      easing: (t) => 1 - Math.pow(1 - t, 4),
      smoothWheel: true,
    });
    lenis.on("scroll", (l: Lenis) => {
      bridge.scroll = l.limit > 0 ? l.scroll / l.limit : 0;
    });
  }
  if (!started) {
    gsap.ticker.lagSmoothing(0); // never "catch up" after a hitch — R3F delta stays honest.
    gsap.ticker.add(tick);
    started = true;
  }
  return lenis;
}

export function stopClock(): void {
  gsap.ticker.remove(tick);
  started = false;
  lenis?.destroy();
  lenis = null;
}

export function getLenis(): Lenis | null {
  return lenis;
}

/** Subscribe to the shared frame. Returns an unsubscribe fn. */
export function onFrame(fn: FrameFn): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}
