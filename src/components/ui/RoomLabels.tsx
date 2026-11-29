"use client";

/**
 * Room labels (LAYER 3). Positioned per frame by PlanProjector (outer node transform);
 * revealed with a 70ms stagger as the plan dissolves in. Hover/click sync with the 3D rooms.
 * Only transform + opacity animate; colour flips are instant.
 * On phone layouts (under 768 px, or a landscape phone) labels would overlap, so only the selected (tapped / focused) room keeps its label;
 * the plan sheet lists every room.
 */
import { useEffect, useRef, useState } from "react";
import { bridge } from "@/lib/bridge";
import { PHONE_MQ, onMediaChange } from "@/lib/device";
import { formatInt } from "@/lib/format";
import { type RoomId, getPlanLayout } from "@/lib/plan";
import { useExperience } from "@/store/experience";
import { CountUp } from "./CountUp";
import { tapRoom } from "@/lib/navigation";
import { revealIn, revealOut } from "./reveal";

export function RoomLabels() {
  const root = useRef<HTMLDivElement>(null);
  const selectedId = useExperience((s) => s.selectedId);
  const open = useExperience((s) => s.viewScene === "plan" && s.mode === "plan");
  const hovered = useExperience((s) => s.hoveredRoomId);
  const focused = useExperience((s) => s.focusedRoomId);
  const layout = getPlanLayout(selectedId);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(PHONE_MQ);
    const on = () => setNarrow(mq.matches);
    on();
    return onMediaChange(mq, on);
  }, []);

  useEffect(() => {
    // Labels land while the dissolve is still resolving (~40% in).
    const t = open ? revealIn(root.current, 0.35) : revealOut(root.current);
    return () => {
      t?.kill();
    };
  }, [open]);

  const setRef = (id: RoomId) => (el: HTMLDivElement | null) => {
    if (el) bridge.roomLabelEls[id] = el;
    else delete bridge.roomLabelEls[id];
  };

  return (
    <div ref={root} aria-hidden={!open} className="absolute inset-0">
      {layout.rooms.map((r) => {
        const active = hovered === r.id || (!hovered && focused === r.id);
        const selected = focused === r.id || hovered === r.id;
        const shown = !narrow || selected;
        return (
          <div
            key={r.id}
            ref={setRef(r.id)}
            aria-hidden={!shown}
            className={`absolute left-0 top-0 will-change-transform transition-opacity duration-500 ease-lux ${shown ? "opacity-100" : "pointer-events-none opacity-0"}`}
            style={{ transform: "translate3d(-9999px,0,0)" }}
          >
            <button
              type="button"
              data-reveal
              tabIndex={open && shown ? 0 : -1}
              onPointerEnter={() => useExperience.getState().setHoveredRoom(r.id)}
              onPointerLeave={() => {
                const s = useExperience.getState();
                if (s.hoveredRoomId === r.id) s.setHoveredRoom(null);
              }}
              onFocus={() => useExperience.getState().setHoveredRoom(r.id)}
              onBlur={() => useExperience.getState().setHoveredRoom(null)}
              onClick={() => tapRoom(r.id)}
              className={`invisible flex -translate-x-1/2 -translate-y-full flex-col items-center pb-1 ${open ? "pointer-events-auto" : "pointer-events-none"}`}
            >
              {/* Ink chip, same as the tower cards. The 14 px backdrop blur is fine-pointer only:
                  on touch these move with the orbit every frame, and a blur there cost 40 vs 88 fps
                  (measured); a slightly more opaque white stands in. */}
              <span
                className={`room-chip relative border px-3 py-2 transition-colors duration-500 ease-lux ${active ? "border-[#C9A227]/70" : "border-bone/15"}`}
              >
                <span className="block whitespace-nowrap font-display text-[17px] font-normal leading-none text-bone">{r.name}</span>
                <span className="mt-1.5 block whitespace-nowrap text-center text-[10px] font-normal uppercase tracking-[0.14em] tabular-nums text-mist">
                  <CountUp value={r.areaM2} format={(v) => v.toFixed(0)} duration={0.6} /> m² · <CountUp value={r.areaSF} format={formatInt} duration={0.6} /> sf
                </span>
                {/* Brass underline: transform-only state change. */}
                <span
                  className={`absolute inset-x-0 -bottom-px h-px origin-left bg-[#C9A227] transition-transform duration-500 ease-lux ${active ? "scale-x-100" : "scale-x-0"}`}
                />
              </span>
              <span className="h-5 w-px bg-[#C9A227]/55" />
              <span className={`h-1.5 w-1.5 rounded-full bg-[#C9A227] transition-transform duration-500 ease-lux ${active ? "scale-150" : "scale-100"}`} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
