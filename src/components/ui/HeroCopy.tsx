"use client";

import { useEffect, useRef } from "react";
import { INVENTORY_SUMMARY } from "@/data/units";
import { PRICES_PUBLISHED } from "@/data/pricing";
import { formatPrice, formatInt } from "@/lib/format";
import { useExperience } from "@/store/experience";
import { CountUp } from "./CountUp";
import { revealIn, revealOut } from "./reveal";

export function HeroCopy() {
  const root = useRef<HTMLDivElement>(null);
  const mode = useExperience((s) => s.mode);
  const loaderDone = useExperience((s) => s.loaderDone);
  const drawer = useExperience((s) => s.availabilityOpen);
  const visible = loaderDone && mode === "hero" && !drawer;
  const first = useRef(true);

  useEffect(() => {
    if (!loaderDone) return;
    // First reveal waits for the camera intro to read; returns from facade come back faster.
    const t = visible ? revealIn(root.current, first.current ? 1.1 : 0.7) : revealOut(root.current);
    if (visible) first.current = false;
    return () => {
      t?.kill();
    };
  }, [visible, loaderDone]);

  return (
    <section ref={root} aria-hidden={!visible} className="absolute bottom-10 left-6 right-6 max-w-[560px] desk:bottom-14 desk:left-14">
      <p data-reveal className="label invisible text-brass">
        Waterfront · 32 Floors · 128 Residences
      </p>
      {/* Not `invisible`: the headline paints with the first frame, under the opaque loader, so it
          (the page's largest text) is the LCP at first paint rather than when the loader lifts.
          revealIn's fromTo hides it the instant loaderDone flips, before the veil fades: no flash. */}
      <h1 data-reveal className="mt-5 font-display text-[44px] font-light leading-[0.95] text-bone desk:text-[76px]">
        Light, held
        <br />
        <span className="italic text-bone/85">above the bay.</span>
      </h1>
      <p data-reveal className="invisible mt-5 max-w-[420px] text-[15px] font-light leading-relaxed text-bone/65 hidden desk:block">
        Hover the tower to preview any residence. Select one to step up to its façade.
      </p>
      <div data-reveal className="invisible mt-8 flex flex-wrap items-end gap-x-8 gap-y-4 border-t border-bone/10 pt-5">
        <Metric label="Available" dot="bg-available">
          <CountUp from={0} value={loaderDone ? INVENTORY_SUMMARY.available : 0} format={formatInt} delay={1.3} duration={1.6} />
        </Metric>
        <Metric label="Reserved" dot="bg-reserved">
          <CountUp from={0} value={loaderDone ? INVENTORY_SUMMARY.reserved : 0} format={formatInt} delay={1.38} duration={1.6} />
        </Metric>
        <Metric label="Sold" dot="bg-sold">
          <CountUp from={0} value={loaderDone ? INVENTORY_SUMMARY.sold : 0} format={formatInt} delay={1.46} duration={1.6} />
        </Metric>
        <div className="ml-auto text-right">
          <div className="label text-mist">{PRICES_PUBLISHED ? "From" : "Prices"}</div>
          <div className="mt-1 font-display text-2xl font-light text-bone">
            <CountUp from={0} value={loaderDone ? INVENTORY_SUMMARY.fromPriceEUR : 0} format={formatPrice} delay={1.5} duration={1.8} />
          </div>
        </div>
      </div>
      <div data-reveal className="invisible mt-6 flex items-center gap-6">
        <a
          href="/availability"
          onClick={(e) => {
            e.preventDefault();
            useExperience.getState().setAvailabilityOpen(true);
          }}
          className={`label border border-brass/60 px-5 py-3 text-brass transition-[opacity,transform] duration-500 ease-lux hover:-translate-y-0.5 ${visible ? "pointer-events-auto" : "pointer-events-none"}`}
        >
          View availability
        </a>
        <span className="label hidden text-mist desk:inline">Scroll to descend</span>
      </div>
    </section>
  );
}

function Metric({ label, dot, children }: { label: string; dot: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="label flex items-center gap-2 text-mist">
        <span className={`inline-block h-1.5 w-1.5 rounded-full ${dot}`} />
        {label}
      </div>
      <div className="mt-1 font-display text-2xl font-light text-bone">{children}</div>
    </div>
  );
}
