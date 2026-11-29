"use client";

/**
 * Availability panel — filterable list of all 128 residences (LAYER 3).
 *
 * Selecting a row sends the SAME machine event as clicking the 3D model (SELECT_UNIT), so the
 * camera flight, x-ray, detail panel and URL all follow for free. Row hover ↔ tower hover is
 * two-way. Sold rows are dimmed but still selectable, exactly like a sold unit on the tower.
 *
 * Keyboard equivalents of every interactive 3D element live here: tower units → the rows; plan
 * rooms → the "Rooms" strip for the selected residence (which also reaches them from the façade).
 */
import { useEffect, useMemo, useState } from "react";
import { roomsOf } from "@/data/roomViews";
import { type Unit, getUnit } from "@/data/units";
import { isPhoneLayout } from "@/lib/device";
import {
  ASPECT_OPTIONS,
  BED_OPTIONS,
  DEFAULT_FILTER,
  PRICE_BOUNDS,
  PRICE_FILTER_ENABLED,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  type UnitFilter,
  filterToQuery,
  filterUnits,
  isFilterDefault,
} from "@/lib/availability";
import { formatBaths, formatPrice, formatInt } from "@/lib/format";
import { enterRoom, openPlan } from "@/lib/navigation";
import { planIntent } from "@/lib/planAssets";
import { ROOM_NAMES } from "@/lib/plan";
import { useExperience } from "@/store/experience";
import { SheetHandle, useBottomSheet } from "./BottomSheet";
import { CountUp } from "./CountUp";
import { revealIn } from "./reveal";
import { StatusDot, statusLabel } from "./Status";

const eurShort = (v: number) => `€${(v / 1_000_000).toFixed(2)}M`;

/** Tower hover is only meaningful while the tower is the interactive scene. */
const towerInteractive = () => {
  const s = useExperience.getState();
  return s.viewScene === "tower" && (s.mode === "hero" || s.mode === "facade");
};

export function AvailabilityPanel() {
  const open = useExperience((s) => s.availabilityOpen);
  const selectedId = useExperience((s) => s.selectedId);
  const hoveredId = useExperience((s) => s.hoveredId);
  const setOpen = useExperience((s) => s.setAvailabilityOpen);
  // Phone: a near-full-height sheet, open expanded; a downward fling on the handle closes it.
  const sheet = useBottomSheet<HTMLElement>({ open, startExpanded: true, onDismiss: () => setOpen(false) });
  const root = sheet.ref;
  const [filter, setFilter] = useState<UnitFilter>(DEFAULT_FILTER);
  const [openCount, setOpenCount] = useState(0);

  const results = useMemo(() => filterUnits(filter), [filter]);
  const query = filterToQuery(filter);

  useEffect(() => {
    if (!open) return;
    setOpenCount((n) => n + 1); // remount the list → its stagger replays on every open
    const t = revealIn(root.current, 0.15);
    return () => {
      t?.kill();
    };
  }, [open]);

  const patch = (p: Partial<UnitFilter>) => setFilter((f) => ({ ...f, ...p }));
  const toggleStatus = (s: (typeof STATUS_OPTIONS)[number]) =>
    setFilter((f) => ({ ...f, status: f.status.includes(s) ? f.status.filter((x) => x !== s) : [...f.status, s] }));

  const select = (u: Unit) => {
    const s = useExperience.getState();
    s.setHovered(null);
    s.send({ type: "SELECT_UNIT", id: u.id });
    // Small screens: get out of the way so the flight is actually visible.
    if (isPhoneLayout()) setOpen(false);
  };

  return (
    <aside
      ref={root}
      aria-label="Availability"
      aria-hidden={!open}
      inert={!open}
      className={`pointer-events-auto absolute inset-x-0 bottom-0 top-[7dvh] z-40 flex flex-col border-t border-bone/10 bg-ink/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl transition-[transform,opacity] duration-[600ms] ease-lux desk:inset-y-0 desk:left-auto desk:right-0 desk:top-0 desk:w-[460px] desk:border-l desk:border-t-0 desk:bg-ink/85 desk:pb-0 ${
        open ? "opacity-100 desk:translate-x-0" : "pointer-events-none opacity-0 desk:translate-x-full"
      }`}
    >
      <div {...sheet.handleProps}>
        <SheetHandle expanded={sheet.expanded} onToggle={() => setOpen(false)} label="availability (close)" handleProps={{}} className="" />
        {/* Header */}
        <div className="flex items-start justify-between px-6 pb-4 pt-1 desk:px-8 desk:pt-28">
        <div data-reveal className="invisible">
          <div className="label text-brass">Availability</div>
          <h2 className="mt-2 font-display text-4xl font-light text-bone">Residences</h2>
          <p className="label mt-3 text-mist" aria-live="polite">
            Showing <CountUp value={results.length} format={formatInt} duration={0.6} /> of 128
          </p>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close availability" className="label mt-1 border border-bone/15 px-3 py-2 text-bone/80 transition-[opacity,transform] duration-500 ease-lux hover:-translate-y-0.5">
          Close <span className="text-mist">Esc</span>
        </button>
        </div>
      </div>

      {/* Filters */}
      <div data-reveal className="invisible space-y-4 border-y border-bone/10 px-6 py-5 desk:px-8">
        <Segment label="Beds">
          <Chip active={filter.beds === null} onClick={() => patch({ beds: null })}>Any</Chip>
          {BED_OPTIONS.map((b) => (
            <Chip key={b} active={filter.beds === b} onClick={() => patch({ beds: b })}>
              {b}
            </Chip>
          ))}
        </Segment>
        <Segment label="Aspect">
          <Chip active={filter.aspect === null} onClick={() => patch({ aspect: null })}>Any</Chip>
          {ASPECT_OPTIONS.map((a) => (
            <Chip key={a} active={filter.aspect === a} onClick={() => patch({ aspect: a })}>
              {a === "ocean" ? "Ocean" : "Bay"}
            </Chip>
          ))}
        </Segment>
        <Segment label="Status">
          {STATUS_OPTIONS.map((s) => (
            <Chip key={s} active={filter.status.includes(s)} onClick={() => toggleStatus(s)} pressed>
              <StatusDot status={s} /> {statusLabel(s)}
            </Chip>
          ))}
        </Segment>

        {PRICE_FILTER_ENABLED && (
        <div>
          <div className="flex items-baseline justify-between">
            <span className="label text-mist">Price</span>
            <span className="font-display text-[17px] font-light tabular-nums text-bone">
              <CountUp value={filter.minPrice} format={eurShort} duration={0.5} /> – <CountUp value={filter.maxPrice} format={eurShort} duration={0.5} />
            </span>
          </div>
          <div className="relative mt-3 h-5">
            <span aria-hidden className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-bone/15" />
            <span
              aria-hidden
              className="absolute top-1/2 h-px -translate-y-1/2 bg-brass"
              style={{
                left: `${((filter.minPrice - PRICE_BOUNDS.min) / (PRICE_BOUNDS.max - PRICE_BOUNDS.min)) * 100}%`,
                right: `${100 - ((filter.maxPrice - PRICE_BOUNDS.min) / (PRICE_BOUNDS.max - PRICE_BOUNDS.min)) * 100}%`,
              }}
            />
            <input
              type="range"
              aria-label="Minimum price"
              min={PRICE_BOUNDS.min}
              max={PRICE_BOUNDS.max}
              step={PRICE_BOUNDS.step}
              value={filter.minPrice}
              onChange={(e) => patch({ minPrice: Math.min(Number(e.target.value), filter.maxPrice - PRICE_BOUNDS.step) })}
              className="range-thumb absolute inset-0 w-full"
            />
            <input
              type="range"
              aria-label="Maximum price"
              min={PRICE_BOUNDS.min}
              max={PRICE_BOUNDS.max}
              step={PRICE_BOUNDS.step}
              value={filter.maxPrice}
              onChange={(e) => patch({ maxPrice: Math.max(Number(e.target.value), filter.minPrice + PRICE_BOUNDS.step) })}
              className="range-thumb absolute inset-0 w-full"
            />
          </div>
        </div>
        )}

        <div className="flex items-center justify-between gap-4">
          <label className="label flex items-center gap-3 text-mist">
            Sort
            <select
              value={filter.sort}
              onChange={(e) => patch({ sort: e.target.value as UnitFilter["sort"] })}
              className="border border-bone/15 bg-ink px-2 py-1.5 text-[12px] normal-case tracking-normal text-bone"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setFilter(DEFAULT_FILTER)}
            className={`label text-brass transition-opacity duration-500 ease-lux ${isFilterDefault(filter) ? "pointer-events-none opacity-0" : "opacity-100"}`}
          >
            Reset
          </button>
        </div>
      </div>

      <RoomsStrip selectedId={selectedId} onGo={() => setOpen(false)} />

      {/* Results — native scroll; Lenis must not hijack the wheel here. */}
      <div data-lenis-prevent className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ul key={`${query}|${openCount}`} className="divide-y divide-bone/5" aria-label="Matching residences">
          {results.map((u, i) => (
            <Row
              key={u.id}
              unit={u}
              index={i}
              selected={u.id === selectedId}
              hovered={u.id === hoveredId}
              onSelect={select}
            />
          ))}
        </ul>
        {results.length === 0 && (
          <div className="px-8 py-16 text-center">
            <p className="font-display text-2xl italic text-bone/80">No residences match.</p>
            <button type="button" onClick={() => setFilter(DEFAULT_FILTER)} className="label mt-4 text-brass">
              Reset filters
            </button>
          </div>
        )}
        <p className="label px-8 py-6 text-mist">
          <a href={`/availability${query ? `?${query}` : ""}`} className="underline decoration-bone/20 underline-offset-4 hover:text-bone">
            Open the accessible list view
          </a>
        </p>
      </div>
    </aside>
  );
}

function Row({ unit: u, index, selected, hovered, onSelect }: { unit: Unit; index: number; selected: boolean; hovered: boolean; onSelect: (u: Unit) => void }) {
  const sold = u.status === "sold";
  return (
    <li
      // Stagger: 60ms per row, capped so a long list never waits seconds for its tail.
      className="animate-[rowIn_500ms_cubic-bezier(0.22,1,0.36,1)_both]"
      style={{ animationDelay: `${Math.min(index, 10) * 60}ms` }}
    >
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        aria-label={`Residence ${u.floor}${u.line}, level ${u.floor}, ${u.beds} bedrooms, ${formatInt(u.sf)} square feet, ${u.aspect} view, ${sold ? "sold" : `${formatPrice(u.priceEUR)}, ${statusLabel(u.status)}`}`}
        onClick={() => onSelect(u)}
        // Hover AND keyboard focus light the unit on the tower, as pointing at it would.
        onPointerEnter={() => towerInteractive() && useExperience.getState().setHovered(u.id)}
        onFocus={() => towerInteractive() && useExperience.getState().setHovered(u.id)}
        onPointerLeave={() => {
          const s = useExperience.getState();
          if (s.hoveredId === u.id) s.setHovered(null);
        }}
        onBlur={() => {
          const s = useExperience.getState();
          if (s.hoveredId === u.id) s.setHovered(null);
        }}
        className={`group relative grid w-full grid-cols-[64px_1fr_auto] items-center gap-4 px-6 py-4 text-left desk:px-8 ${sold ? "opacity-45" : ""}`}
      >
        {/* Hover/selection wash: opacity-only transitions. */}
        <span aria-hidden className={`absolute inset-0 bg-bone/[0.04] transition-opacity duration-500 ease-lux ${hovered || selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`} />
        <span aria-hidden className={`absolute inset-y-3 left-0 w-px origin-top bg-brass transition-transform duration-500 ease-lux ${selected ? "scale-y-100" : "scale-y-0"}`} />

        <span className="relative font-display text-[28px] font-light leading-none text-bone">
          {u.floor}
          <span className={selected ? "italic text-brass" : "italic text-bone/70"}>{u.line}</span>
        </span>
        <span className="relative">
          <span className="block text-[13px] font-light text-bone/90">
            {u.beds} bed · {formatBaths(u.baths)} bath · {formatInt(u.sf)} sf
          </span>
          <span className="label mt-1 block text-[10px] text-mist">
            Level {u.floor} · {u.aspect === "ocean" ? "Ocean" : "Bay"}
          </span>
        </span>
        <span className="relative text-right">
          <span className="block font-display text-lg font-light tabular-nums text-bone">{sold ? "Sold" : formatPrice(u.priceEUR)}</span>
          <span className="label mt-1 flex items-center justify-end gap-1.5 text-[10px] text-mist">
            <StatusDot status={u.status} /> {statusLabel(u.status)}
          </span>
        </span>
      </button>
    </li>
  );
}

/** The selected residence's floor plan + rooms: the keyboard route to every room in the dollhouse. */
function RoomsStrip({ selectedId, onGo }: { selectedId: string | null; onGo: () => void }) {
  const mode = useExperience((s) => s.mode);
  const roomId = useExperience((s) => s.roomId);
  const webgl = useExperience((s) => s.webgl);
  const unit = getUnit(selectedId);
  if (!unit || webgl !== "ok") return null; // plans and rooms are 3D-only
  return (
    <nav aria-label={`Residence ${unit.floor}${unit.line}: floor plan and rooms`} className="border-b border-bone/10 px-6 py-4 desk:px-8" {...planIntent}>
      <div className="flex items-baseline justify-between">
        <span className="label text-mist">
          Residence {unit.floor}
          {unit.line} · Rooms
        </span>
        <button
          type="button"
          onClick={() => {
            if (openPlan() && isPhoneLayout()) onGo();
          }}
          aria-current={mode === "plan" ? "page" : undefined}
          className={`label transition-opacity duration-500 ease-lux hover:opacity-100 ${mode === "plan" ? "text-brass" : "text-bone/70"}`}
        >
          Floor plan →
        </button>
      </div>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {roomsOf(selectedId).map((id) => {
          const here = mode === "room" && roomId === id;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => {
                  enterRoom(id);
                  onGo(); // the room view is full-screen: get out of its way
                }}
                aria-current={here ? "page" : undefined}
                aria-label={`Enter ${ROOM_NAMES[id]}`}
                className={`label border px-3 py-2 text-[10px] transition-[border-color,color] duration-500 ease-lux ${here ? "border-brass/70 text-brass" : "border-bone/15 text-bone/70 hover:text-bone"}`}
              >
                {ROOM_NAMES[id]}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Segment({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="label text-mist">{label}</span>
      <div className="flex flex-wrap justify-end gap-1.5">{children}</div>
    </div>
  );
}

function Chip({ active, onClick, children, pressed }: { active: boolean; onClick: () => void; children: React.ReactNode; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed ? active : undefined}
      className={`label relative flex items-center gap-1.5 border px-3 py-2 text-[10px] ${active ? "border-brass/70 text-brass" : "border-bone/15 text-bone/60 hover:text-bone"}`}
    >
      {children}
    </button>
  );
}
