"use client";

/**
 * Room hotspots (LAYER 3). RoomView writes each marker's screen position + visibility every
 * frame (outer node: transform/opacity); this component owns content and the reveal (inner node).
 *
 * A small pulsing dot; its label slides out on hover / focus. Clicking opens the detail card and,
 * in a pano, eases the view onto the point and moves in towards it. Closing the card backs out.
 */
import { useEffect, useRef, useState } from "react";
import { roomViewFor } from "@/data/roomViews";
import { bridge } from "@/lib/bridge";
import { aimLook, releaseAim } from "@/lib/roomLook";
import { useExperience } from "@/store/experience";
import { revealIn, revealOut } from "./reveal";

export function RoomHotspots() {
  const root = useRef<HTMLDivElement>(null);
  const viewRoomId = useExperience((s) => s.viewRoomId);
  const selectedId = useExperience((s) => s.selectedId);
  const open = useExperience((s) => s.viewScene === "room" && s.mode === "room");
  const [openId, setOpenId] = useState<string | null>(null);
  const spec = viewRoomId ? roomViewFor(selectedId, viewRoomId) : null;

  useEffect(() => {
    setOpenId(null);
  }, [viewRoomId]);

  useEffect(() => {
    // Land as the dissolve resolves, staggered 70ms.
    const t = open ? revealIn(root.current, 0.45) : revealOut(root.current);
    return () => {
      t?.kill();
    };
  }, [open, viewRoomId]);

  const setRef = (id: string) => (el: HTMLDivElement | null) => {
    if (el) bridge.hotspotEls[id] = el;
    else delete bridge.hotspotEls[id];
  };

  if (!spec) return null;
  const pano = spec.type === "pano";

  return (
    <div ref={root} aria-hidden={!open} className="absolute inset-0">
      {spec.hotspots.map((h) => {
        const isOpen = openId === h.id;
        return (
          <div key={h.id} ref={setRef(h.id)} className="absolute left-0 top-0 will-change-transform" style={{ transform: "translate3d(-9999px,0,0)" }}>
            <div data-reveal className={`invisible relative -translate-x-1/2 -translate-y-1/2 ${open ? "pointer-events-auto" : "pointer-events-none"}`}>
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                aria-label={h.label}
                aria-expanded={h.detail ? isOpen : undefined}
                onClick={() => {
                  const next = isOpen ? null : h.id;
                  setOpenId(next);
                  if (!pano) return;
                  if (next) aimLook(h.u, h.v);
                  else releaseAim();
                }}
                className="group relative grid h-11 w-11 place-items-center"
              >
                {/* Pulse — transform/opacity keyframes only. */}
                <span className="absolute inset-[11px] animate-[hotspot_2.6s_cubic-bezier(0.22,1,0.36,1)_infinite] rounded-full border border-brass/80" />
                <span className="absolute inset-[15px] rounded-full bg-ink/60 pointer-fine:bg-ink/40 pointer-fine:backdrop-blur-sm" />
                <span className={`relative h-2 w-2 rounded-full bg-brass shadow-[0_0_10px_rgba(201,162,39,0.75)] transition-transform duration-500 ease-lux ${isOpen ? "scale-125" : "scale-100 group-hover:scale-125"}`} />
                <span
                  className={`label pointer-events-none absolute left-full top-1/2 ml-1 -translate-y-1/2 whitespace-nowrap border border-bone/15 bg-ink/90 px-3 py-2 text-[10px] text-bone pointer-fine:bg-ink/75 pointer-fine:backdrop-blur-sm transition-[opacity,transform] duration-500 ease-lux ${
                    isOpen ? "translate-x-0 opacity-100" : "-translate-x-1 opacity-0 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
                  }`}
                >
                  {h.label}
                </span>
              </button>
              {h.detail && (
                <div
                  className={`absolute left-1/2 top-full mt-3 w-60 -translate-x-1/2 border border-bone/10 bg-ink/92 p-4 pointer-fine:bg-ink/80 pointer-fine:backdrop-blur-md transition-[opacity,transform] duration-500 ease-lux ${
                    isOpen ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none translate-y-1 opacity-0"
                  }`}
                >
                  <div className="label text-brass">{h.label}</div>
                  <p className="mt-2 font-display text-[17px] italic leading-snug text-bone/85">{h.detail}</p>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
