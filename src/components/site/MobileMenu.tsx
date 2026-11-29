"use client";

/**
 * Phone navigation: a native <details> (works without JavaScript); with JS it also closes after a
 * link is chosen, on Escape and on an outside tap.
 */
import { useEffect, useRef } from "react";
import { SITE_LINKS } from "./links";

export function MobileMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => ref.current?.removeAttribute("open");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, []);

  return (
    <details ref={ref} className="menu relative lg:hidden">
      <summary className="label flex h-11 items-center gap-3 px-1 text-plum" aria-label="Menu">
        <svg aria-hidden width="18" height="10" viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth="1">
          <path d="M0 1h18M0 9h18" />
        </svg>
        Menu
      </summary>
      <nav aria-label="Main" className="menu-panel glass-chip absolute right-0 top-full z-40 mt-3 flex w-64 flex-col py-2">
        {SITE_LINKS.map((l) => (
          <a key={l.href} href={l.href} onClick={() => ref.current?.removeAttribute("open")} className="label px-5 py-3.5 text-plum hover:bg-plum/5">
            {l.label}
          </a>
        ))}
      </nav>
    </details>
  );
}
