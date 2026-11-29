"use client";

/**
 * Scroll reveal for flat pages: elements marked `data-inview` fade/rise in once (500 ms, house
 * ease, transform + opacity). Without JavaScript, or with reduced motion, everything is simply
 * visible. Only elements still below the fold when this runs are held back, so nothing that is
 * already on screen ever blinks.
 */
import { useEffect } from "react";

export function InView() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.inview = "in";
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    for (const el of document.querySelectorAll<HTMLElement>("[data-inview]")) {
      if (el.getBoundingClientRect().top < window.innerHeight * 0.92) continue;
      el.dataset.inview = "pending";
      io.observe(el);
    }
    return () => io.disconnect();
  }, []);
  return null;
}
