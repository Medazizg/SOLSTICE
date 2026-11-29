"use client";

import gsap from "gsap";
import { useEffect, useLayoutEffect, useRef } from "react";
import { DUR, EASE_REVEAL, dur } from "@/lib/motion";

interface Props {
  value: number;
  format: (v: number) => string;
  /** Value shown on first mount before counting to `value` (defaults to `value`: no count on mount). */
  from?: number;
  duration?: number;
  delay?: number;
  className?: string;
}

/**
 * Numbers never snap: every change tweens from the currently *displayed* value.
 * Text is written straight to the DOM node — no React render per tick.
 */
export function CountUp({ value, format, from, duration = DUR.count, delay = 0, className }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const proxy = useRef({ v: from ?? value });
  const fmt = useRef(format);
  fmt.current = format;

  useLayoutEffect(() => {
    if (ref.current) ref.current.textContent = fmt.current(proxy.current.v);
  }, []);

  useEffect(() => {
    const tween = gsap.to(proxy.current, {
      v: value,
      duration: dur(duration),
      delay: dur(delay),
      ease: EASE_REVEAL,
      overwrite: true,
      onUpdate: () => {
        if (ref.current) ref.current.textContent = fmt.current(proxy.current.v);
      },
    });
    return () => {
      tween.kill();
    };
  }, [value, duration, delay]);

  return <span ref={ref} className={`tabular-nums ${className ?? ""}`} />;
}
