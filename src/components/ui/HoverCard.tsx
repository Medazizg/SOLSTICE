"use client";

/**
 * Unit card projected to screen space. Outer node: position (written per-frame by the
 * Projector, transform only). Inner node: reveal (opacity + transform CSS transition).
 * Touch: the first tap on a unit opens this card; tapping the card (or the unit again) enters.
 */
import { useEffect, useRef, useState } from "react";
import { getUnit, type Unit } from "@/data/units";
import { bridge } from "@/lib/bridge";
import { formatBaths, formatPrice, formatFloor, formatInt } from "@/lib/format";
import { useExperience } from "@/store/experience";
import { CountUp } from "./CountUp";
import { StatusDot, statusLabel } from "./Status";

export function HoverCard() {
  const outer = useRef<HTMLDivElement>(null);
  const hoveredId = useExperience((s) => s.hoveredId);
  const selectedId = useExperience((s) => s.selectedId);
  const loaderDone = useExperience((s) => s.loaderDone);
  const last = useRef<Unit | undefined>(undefined);
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(window.matchMedia("(hover: none)").matches), []);

  useEffect(() => {
    bridge.hoverCardEl = outer.current;
    return () => {
      bridge.hoverCardEl = null;
    };
  }, []);

  const live = hoveredId && hoveredId !== selectedId ? getUnit(hoveredId) : undefined;
  if (live) last.current = live; // keep content during the fade-out
  const u = last.current;
  const open = !!live && loaderDone;

  return (
    <div ref={outer} className="absolute left-0 top-0 z-20 w-[292px] will-change-transform" style={{ transform: "translate3d(-9999px,0,0)" }}>
      <div
        className={`origin-bottom-left border border-bone/10 bg-ink/90 p-5 pointer-fine:bg-ink/72 pointer-fine:backdrop-blur-md transition-[opacity,transform] duration-500 ease-lux ${
          open ? "translate-y-0 scale-100 opacity-100" : "translate-y-2 scale-[0.98] opacity-0"
        } ${open && touch ? "pointer-events-auto" : "pointer-events-none"}`}
        aria-hidden={!open}
        onClick={() => {
          if (!open || !u) return;
          const s = useExperience.getState();
          s.setHovered(null);
          s.send({ type: "SELECT_UNIT", id: u.id });
        }}
      >
        {u && (
          <>
            <div className="flex items-center justify-between">
              <span className="label text-mist">
                Level <CountUp value={u.floor} format={formatFloor} duration={0.6} /> · Residence {u.line}
              </span>
              <span className="label flex items-center gap-2 text-bone/80">
                <StatusDot status={u.status} />
                {statusLabel(u.status)}
              </span>
            </div>
            <div className="mt-3 font-display text-[34px] font-light leading-none text-bone">
              {u.floor}
              <span className="italic text-brass">{u.line}</span>
              <span className="ml-3 align-middle text-base italic text-mist">{u.aspect === "ocean" ? "Ocean view" : "Bay view"}</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-bone/10 pt-4">
              <Stat label="Beds" value={String(u.beds)} />
              <Stat label="Baths" value={formatBaths(u.baths)} />
              <div>
                <div className="label text-mist">Sq ft</div>
                <div className="mt-1 text-sm font-light text-bone">
                  <CountUp value={u.sf} format={formatInt} duration={0.6} />
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-end justify-between">
              <div className="font-display text-2xl font-light text-bone">
                {u.status === "sold" ? <span className="text-mist">Sold</span> : <CountUp value={u.priceEUR} format={formatPrice} duration={0.7} />}
              </div>
              <span className="label text-brass">{touch ? "Tap to view →" : "Explore →"}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="label text-mist">{label}</div>
      <div className="mt-1 text-sm font-light text-bone">{value}</div>
    </div>
  );
}
