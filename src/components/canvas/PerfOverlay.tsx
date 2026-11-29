"use client";

/**
 * r3f-perf, loaded only with `?perf` — it never ships in the default bundle path.
 * Exposes window.__r3fPerf() → r3f-perf's own accumulated numbers, to cross-check PerfProbe.
 */
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const Perf = dynamic(() => import("r3f-perf").then((m) => m.Perf), { ssr: false });

export function PerfOverlay() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("perf")) return;
    setOn(true);
    void import("r3f-perf").then(({ getPerf }) => {
      (window as unknown as { __r3fPerf: () => unknown }).__r3fPerf = () => {
        const p = getPerf();
        const a = p.accumulated;
        const n = Math.max(1, a.totalFrames);
        return {
          frames: a.totalFrames,
          avgCalls: +(a.gl.calls / n).toFixed(1),
          maxCalls: a.max.gl.calls,
          avgTriangles: Math.round(a.gl.triangles / n),
          maxTriangles: a.max.gl.triangles,
          avgFps: +(a.log.fps / n).toFixed(1),
          avgCpuMs: +(a.log.cpu / n).toFixed(2),
          avgGpuMs: +(a.log.gpu / n).toFixed(2),
        };
      };
    });
  }, []);
  if (!on) return null;
  return <Perf position="top-left" deepAnalyze matrixUpdate />;
}
