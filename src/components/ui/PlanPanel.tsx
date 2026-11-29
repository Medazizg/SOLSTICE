"use client";

/**
 * Plan-state panel: room schedule (hover/focus-synced with the 3D rooms), areas, navigation.
 * Desktop: bottom-left card. Phone: bottom sheet that peeks the residence + back row; drag up
 * for the room list (tap a room to frame it, tap again to enter).
 */
import { useEffect, useRef } from "react";
import { type Unit, getUnit } from "@/data/units";
import { formatInt } from "@/lib/format";
import { getPlanLayout, sqmToSf } from "@/lib/plan";
import { useExperience } from "@/store/experience";
import { SheetHandle, useBottomSheet } from "./BottomSheet";
import { CountUp } from "./CountUp";
import { tapRoom } from "@/lib/navigation";
import { revealIn, revealOut } from "./reveal";
import { StatusDot, statusLabel } from "./Status";

export function PlanPanel() {
  const open = useExperience((s) => s.mode === "plan" && s.viewScene === "plan");
  const selectedId = useExperience((s) => s.selectedId);
  const hovered = useExperience((s) => s.hoveredRoomId);
  const focused = useExperience((s) => s.focusedRoomId);
  const canEnter = useExperience((s) => s.mode === "plan" && s.can("ENTER_ROOM"));
  const last = useRef<Unit | undefined>(undefined);
  const live = getUnit(selectedId);
  if (live) last.current = live;
  const u = last.current;
  const layout = getPlanLayout(u?.id);
  const terraceSF = sqmToSf(layout.W * layout.T);
  const sheet = useBottomSheet<HTMLElement>({ open });
  const root = sheet.ref;

  useEffect(() => {
    const t = open ? revealIn(root.current, 0.45) : revealOut(root.current);
    return () => {
      t?.kill();
    };
  }, [open]);

  const s = useExperience.getState;

  return (
    <aside
      ref={root}
      aria-hidden={!open}
      className={`absolute z-10 flex flex-col inset-x-0 bottom-0 max-h-[85dvh] short:left-auto short:w-[min(380px,46vw)] short:border-l short:px-5 short:pt-3 short:pr-[calc(env(safe-area-inset-right)+1.25rem)] border-t border-bone/10 bg-ink/85 p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] backdrop-blur-md transition-opacity duration-[600ms] ease-lux desk:inset-x-auto desk:bottom-14 desk:left-14 desk:max-h-none desk:w-[340px] desk:border desk:bg-ink/75 desk:p-7 ${
        open ? "pointer-events-auto opacity-100 delay-300" : "pointer-events-none opacity-0 delay-150"
      }`}
    >
      {u && (
        <>
          <SheetHandle expanded={sheet.expanded} onToggle={() => sheet.setExpanded((x) => !x)} label="room list" handleProps={sheet.handleProps} />
          <div data-reveal className="invisible flex items-center justify-between">
            <span className="label text-mist">Floor plan</span>
            <span className="label flex items-center gap-2 text-bone/80">
              <StatusDot status={u.status} />
              {statusLabel(u.status)}
            </span>
          </div>
          <h2 data-reveal className="invisible mt-2 font-display text-5xl font-light leading-none text-bone">
            {u.floor}
            <span className="italic text-brass">{u.line}</span>
            <span className="ml-3 align-middle text-base italic text-mist">{u.aspect === "ocean" ? "Ocean" : "Bay"} · Level {u.floor}</span>
          </h2>

          <ul data-reveal className="invisible order-2 mt-5 border-t border-bone/10 pt-2 desk:order-none">
            {layout.rooms.map((r) => {
              const active = hovered === r.id || (!hovered && focused === r.id);
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onPointerEnter={() => s().setHoveredRoom(r.id)}
                    onPointerLeave={() => s().hoveredRoomId === r.id && s().setHoveredRoom(null)}
                    onClick={() => tapRoom(r.id)}
                    className="relative flex w-full items-baseline justify-between py-2.5 text-left"
                  >
                    <span
                      className={`absolute left-0 top-1/2 h-px w-3 origin-left -translate-y-1/2 bg-brass transition-transform duration-500 ease-lux ${active ? "scale-x-100" : "scale-x-0"}`}
                    />
                    <span className={`font-display text-[19px] font-light leading-none transition-transform duration-500 ease-lux ${active ? "translate-x-5 text-brass" : "translate-x-0 text-bone"}`}>{r.name}</span>
                    <span className="text-[12px] font-light tabular-nums text-mist">
                      <CountUp value={r.areaSF} format={formatInt} duration={0.6} /> sf
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div data-reveal className="invisible order-2 mt-4 grid grid-cols-2 gap-4 border-t border-bone/10 pt-4 desk:order-none">
            <div>
              <div className="label text-mist">Interior</div>
              <div className="mt-1 font-display text-2xl font-light text-bone">
                <CountUp value={u.sf} format={formatInt} /> <span className="text-sm text-mist">sf</span>
              </div>
            </div>
            <div>
              <div className="label text-mist">Terrace</div>
              <div className="mt-1 font-display text-2xl font-light text-bone">
                <CountUp value={terraceSF} format={formatInt} /> <span className="text-sm text-mist">sf</span>
              </div>
            </div>
          </div>

          <div data-reveal data-sheet-peek className="invisible order-1 mt-5 flex items-center justify-between gap-3 desk:order-none">
            <button type="button" onClick={() => s().send({ type: "BACK" })} className="label whitespace-nowrap py-2 text-bone/80 transition-opacity duration-500 ease-lux hover:opacity-100">
              ← Façade <span className="text-mist">(Esc)</span>
            </button>
            <span className="label hidden text-mist desk:inline">{canEnter ? "Click a room" : focused ? "Rooms · Phase 3" : "Drag · Scroll"}</span>
            <span className="label text-mist desk:hidden">{sheet.expanded ? "Tap a room twice to enter" : "Rooms ↑"}</span>
          </div>
        </>
      )}
    </aside>
  );
}
