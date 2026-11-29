"use client";

/**
 * Static hero when the 3D view can't run:
 *   unavailable  no WebGL at all, or the renderer failed to start → permanent, the DOM UI (hero
 *                copy, availability list, residence details) keeps working on top of it
 *   lost         the GPU context was taken away (memory pressure: common in Instagram/Facebook
 *                WebViews, or a backgrounded tab) → shown until a rebuilt canvas has presented
 *                real frames; if the browser doesn't hand the context back, "Resume 3D" rebuilds it.
 * The images are renders of the hero itself (public/fallback/), so the swap reads as a pause,
 * not as an error page.
 */
import { useEffect, useState } from "react";
import { inAppBrowser } from "@/lib/device";
import { useExperience } from "@/store/experience";

export function StaticFallback() {
  const webgl = useExperience((s) => s.webgl);
  const rebuilding = useExperience((s) => s.webgl === "ok" && s.canvasKey > 0 && s.canvasReady !== s.canvasKey);
  const show = webgl !== "ok" || rebuilding;
  const [stuck, setStuck] = useState(false);
  const [inApp, setInApp] = useState<string | null>(null);

  useEffect(() => setInApp(inAppBrowser()), []);

  // Lost and not restored within 3 s → offer a manual restart (iOS rarely restores on its own).
  useEffect(() => {
    if (webgl !== "lost") {
      setStuck(false);
      return;
    }
    const t = window.setTimeout(() => setStuck(true), 3000);
    return () => window.clearTimeout(t);
  }, [webgl]);

  return (
    <div aria-hidden={!show} className={`pointer-events-none absolute inset-0 transition-opacity duration-[600ms] ease-lux ${show ? "opacity-100" : "opacity-0"}`}>
      {show && (
        <picture>
          <source media="(orientation: portrait)" srcSet="/fallback/hero-portrait.webp" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/fallback/hero-landscape.webp" alt="" className="h-full w-full object-cover" decoding="async" />
        </picture>
      )}
      {/* Phones: under the nav, clear of the hero copy and its CTA at the bottom. */}
      {webgl !== "ok" && (
        <div className="pointer-events-auto absolute inset-x-6 top-[calc(env(safe-area-inset-top)+6.5rem)] flex flex-col items-start gap-3 desk:inset-x-auto desk:top-auto desk:bottom-14 desk:right-14 desk:max-w-sm desk:items-end desk:text-right">
          <p className="label text-bone/80">
            {webgl === "lost" ? "The 3D view was paused to save memory." : "This browser can't show the 3D tower. Residences, plans and prices all still work."}
          </p>
          {webgl === "unavailable" && inApp && <p className="label text-mist">For the full experience, open this page in Safari or Chrome (••• → Open in browser).</p>}
          {webgl === "lost" && stuck && (
            <button
              type="button"
              onClick={() => useExperience.getState().rebuildCanvas()}
              className="label border border-brass/70 bg-ink/60 px-5 py-3 text-brass backdrop-blur-md transition-transform duration-500 ease-lux hover:-translate-y-0.5"
            >
              Resume 3D
            </button>
          )}
        </div>
      )}
    </div>
  );
}
