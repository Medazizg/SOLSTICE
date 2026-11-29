"use client";

/**
 * Facade-state residence panel. Stays mounted; GSAP staggers its children in/out.
 * Desktop: right-hand card. Phone: bottom sheet that peeks the residence, price and actions;
 * drag up for the full spec.
 */
import { useEffect, useRef } from "react";
import { adjacentUnit, FLOOR_COUNT, getUnit, type Unit } from "@/data/units";
import { formatBaths, formatPrice, formatFloor, formatInt } from "@/lib/format";
import { planIntent } from "@/lib/planAssets";
import { useExperience } from "@/store/experience";
import { SheetHandle, useBottomSheet } from "./BottomSheet";
import { CountUp } from "./CountUp";
import { revealIn, revealOut } from "./reveal";
import { StatusDot, statusLabel } from "./Status";

export function DetailPanel() {
  const mode = useExperience((s) => s.mode);
  const selectedId = useExperience((s) => s.selectedId);
  const send = useExperience((s) => s.send);
  // The plan is 3D-only: without a live WebGL view the button explains instead of acting.
  const canPlan = useExperience((s) => s.mode === "facade" && s.can("OPEN_PLAN") && s.webgl === "ok");
  const last = useRef<Unit | undefined>(undefined);

  const drawer = useExperience((s) => s.availabilityOpen);
  const open = mode === "facade" && !drawer; // the availability drawer owns the right column
  const live = getUnit(selectedId);
  if (live) last.current = live;
  const u = last.current;
  const sheet = useBottomSheet<HTMLElement>({ open });
  const root = sheet.ref;

  useEffect(() => {
    // Content lands while the camera is still settling (~40% into the 1.6s flight).
    const t = open ? revealIn(root.current, 0.55) : revealOut(root.current);
    return () => {
      t?.kill();
    };
  }, [open]);

  const go = (d: number) => {
    if (!u) return;
    const n = adjacentUnit(u.id, d);
    if (n && n.id !== u.id) send({ type: "SELECT_UNIT", id: n.id });
  };

  return (
    <aside
      ref={root}
      aria-hidden={!open}
      className={`absolute z-10 flex flex-col gap-0 transition-opacity duration-[600ms] ease-lux ${open ? "pointer-events-auto opacity-100 delay-300" : "pointer-events-none opacity-0 delay-150"} inset-x-0 bottom-0 max-h-[85dvh] short:left-auto short:w-[min(380px,46vw)] short:border-l short:px-5 short:pt-3 short:pr-[calc(env(safe-area-inset-right)+1.25rem)] border-t border-bone/10 bg-ink/85 p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] backdrop-blur-md desk:inset-x-auto desk:bottom-auto desk:right-10 desk:top-1/2 desk:max-h-none desk:w-[360px] desk:-translate-y-1/2 desk:border desk:bg-ink/75 desk:p-8`}
    >
      {u && (
        <>
          <SheetHandle expanded={sheet.expanded} onToggle={() => sheet.setExpanded((x) => !x)} label="residence details" handleProps={sheet.handleProps} />
          <div data-reveal className="invisible flex items-center justify-between">
            <span className="label text-mist">Residence</span>
            <span className="label flex items-center gap-2 text-bone/80">
              <StatusDot status={u.status} />
              {statusLabel(u.status)}
            </span>
          </div>

          <h2 data-reveal className="invisible mt-2 font-display text-5xl font-light leading-[0.9] text-bone desk:text-7xl">
            <CountUp value={u.floor} format={(v) => String(Math.round(v))} />
            <span className="italic text-brass">{u.line}</span>
          </h2>
          <p data-reveal className="invisible mt-3 hidden font-display text-lg italic text-bone/70 desk:block">
            {u.aspect === "ocean" ? "Open ocean, south-facing terraces." : "Bay and city lights, sunset terraces."}
          </p>

          <dl data-reveal className="invisible order-last mt-4 grid desk:order-none grid-cols-3 gap-y-4 border-t border-bone/10 pt-4 desk:mt-6 desk:pt-5">
            <Field label="Level">
              <CountUp value={u.floor} format={formatFloor} />
              <span className="text-mist">/{FLOOR_COUNT}</span>
            </Field>
            <Field label="Sq ft">
              <CountUp value={u.sf} format={formatInt} />
            </Field>
            <Field label="Aspect">{u.aspect === "ocean" ? "Ocean" : "Bay"}</Field>
            <Field label="Bedrooms" className="hidden desk:block">
              <CountUp value={u.beds} format={(v) => String(Math.round(v))} />
            </Field>
            <Field label="Baths" className="hidden desk:block">{formatBaths(u.baths)}</Field>
            <Field label="Line" className="hidden desk:block">{u.line}</Field>
          </dl>

          <div data-reveal className="invisible mt-4 border-t border-bone/10 pt-4 desk:mt-6 desk:pt-5">
            <div className="label text-mist">{u.status === "sold" ? "Status" : "Price"}</div>
            <div className="mt-1 font-display text-3xl font-light text-bone desk:mt-2 desk:text-4xl">
              {u.status === "sold" ? <span className="text-mist">Sold</span> : <CountUp value={u.priceEUR} format={formatPrice} />}
            </div>
          </div>

          <div data-reveal data-sheet-peek className="invisible mt-5 flex flex-col gap-3 desk:mt-7">
            <button
              type="button"
              disabled={!canPlan}
              {...planIntent}
              onClick={() => send({ type: "OPEN_PLAN" })}
              className="label group flex items-center justify-between border border-brass/60 px-5 py-4 text-brass transition-[opacity,transform] duration-500 ease-lux enabled:hover:-translate-y-0.5 disabled:opacity-45"
            >
              <span>Explore floor plan</span>
              <span className="text-mist">{canPlan ? "→" : "Needs 3D"}</span>
            </button>
            <div className="flex items-center justify-between gap-3">
              <button type="button" onClick={() => send({ type: "BACK" })} className="label py-2 text-bone/70 transition-opacity duration-500 ease-lux hover:opacity-100">
                ← Tower <span className="text-mist">(Esc)</span>
              </button>
              <div className="flex items-center gap-1">
                <button type="button" aria-label="Level below" onClick={() => go(-1)} className="label h-9 w-9 border border-bone/15 text-bone/80 transition-[opacity,transform] duration-500 ease-lux hover:-translate-y-0.5">
                  ↓
                </button>
                <button type="button" aria-label="Level above" onClick={() => go(1)} className="label h-9 w-9 border border-bone/15 text-bone/80 transition-[opacity,transform] duration-500 ease-lux hover:-translate-y-0.5">
                  ↑
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="label text-mist">{label}</dt>
      <dd className="mt-1.5 text-[15px] font-light text-bone">{children}</dd>
    </div>
  );
}
