"use client";

/** `?debug` → live fps / draw calls / triangles / dpr against the budget. */
import { useEffect, useRef, useState } from "react";
import { bridge } from "@/lib/bridge";
import { BUDGET } from "@/lib/budget";
import { onFrame } from "@/lib/clock";
import { useExperience } from "@/store/experience";

export function DebugHud() {
  const [on, setOn] = useState(false);
  const el = useRef<HTMLPreElement>(null);

  useEffect(() => {
    setOn(new URLSearchParams(window.location.search).has("debug"));
  }, []);

  useEffect(() => {
    if (!on) return;
    let acc = 0;
    return onFrame((_, dt) => {
      acc += dt;
      if (acc < 250 || !el.current) return;
      acc = 0;
      const p = bridge.perf;
      const s = useExperience.getState();
      const flag = (v: number, max: number) => (v > max ? " ✕" : "");
      el.current.textContent =
        `fps    ${p.fps}\n` +
        `calls  ${p.calls}/${BUDGET.drawCalls}${flag(p.calls, BUDGET.drawCalls)}\n` +
        `tris   ${p.triangles.toLocaleString()}${flag(p.triangles, BUDGET.triangles)}\n` +
        `dpr    ${p.dpr.toFixed(2)} (${s.quality})\n` +
        `mode   ${s.mode}`;
    });
  }, [on]);

  if (!on) return null;
  return <pre ref={el} className="pointer-events-none fixed bottom-3 right-3 z-[95] bg-black/70 px-3 py-2 font-mono text-[11px] leading-5 text-glass" />;
}
