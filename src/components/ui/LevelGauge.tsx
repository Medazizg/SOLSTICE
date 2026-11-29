"use client";

/** Vertical level ruler. The brass marker glides (transform only) to the active floor. */
import { FLOOR_COUNT, getUnit } from "@/data/units";
import { formatFloor } from "@/lib/format";
import { useExperience } from "@/store/experience";
import { CountUp } from "./CountUp";

const TICKS = Array.from({ length: FLOOR_COUNT }, (_, i) => FLOOR_COUNT - i);

export function LevelGauge() {
  const hoveredId = useExperience((s) => s.hoveredId);
  const selectedId = useExperience((s) => s.selectedId);
  // The plan panel owns the left column; the gauge steps aside there.
  const loaderDone = useExperience((s) => s.loaderDone && (s.mode === "hero" || s.mode === "facade"));
  const unit = getUnit(hoveredId) ?? getUnit(selectedId);
  const floor = unit?.floor ?? 1;
  const active = loaderDone && !!unit;
  // Marker wrapper is gauge-tall, so translateY(%) maps 1:1 onto the ruler.
  const pct = ((FLOOR_COUNT - floor) / (FLOOR_COUNT - 1)) * 100;

  return (
    <div
      aria-hidden
      className={`absolute left-6 top-[13vh] hidden h-[34vh] transition-opacity duration-[600ms] ease-lux desk:block ${loaderDone ? "opacity-100" : "opacity-0"}`}
    >
      <div className="relative flex h-full flex-col justify-between">
        {TICKS.map((f) => (
          <span key={f} className={`block h-px bg-bone/25 ${f % 5 === 0 ? "w-4" : "w-2"}`} />
        ))}
      </div>
      <div className="absolute inset-0 transition-transform duration-[600ms] ease-lux" style={{ transform: `translateY(${pct}%)` }}>
        <div className={`absolute left-0 top-0 flex -translate-y-1/2 items-center gap-3 transition-opacity duration-500 ease-lux ${active ? "opacity-100" : "opacity-0"}`}>
          <span className="block h-px w-7 bg-brass" />
          <span className="label tabular-nums text-brass">
            L<CountUp value={floor} format={formatFloor} duration={0.6} />
          </span>
        </div>
      </div>
      <span className="label absolute -bottom-8 left-0 text-mist">Level</span>
    </div>
  );
}
