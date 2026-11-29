"use client";

/**
 * Room-state chrome: BACK TO FLOOR PLAN (top-left), the room name in the display serif
 * (bottom-left), and ← / → arrows that walk the residence's rooms without leaving the room state
 * (keyboard ← / → too). The neighbours are always preloaded (lib/roomTextures → settleRoom), so a
 * step is a straight cross-fade. The decode-wait sweep is a fallback that only appears if a load
 * ever takes > 250 ms.
 */
import { useEffect, useRef } from "react";
import { adjacentRoom, roomViewFor, roomsOf } from "@/data/roomViews";
import { getUnit } from "@/data/units";
import { ROOM_NAMES, type RoomId } from "@/lib/plan";
import { useExperience } from "@/store/experience";
import { revealIn, revealOut } from "./reveal";

/** Step to the previous / next room of the residence on screen. */
export function stepRoom(dir: 1 | -1): void {
  const s = useExperience.getState();
  if (s.mode !== "room" || !s.roomId) return;
  s.send({ type: "ENTER_ROOM", roomId: adjacentRoom(s.selectedId, s.roomId, dir) });
}

function Arrow({ dir, target, open }: { dir: 1 | -1; target: RoomId; open: boolean }) {
  const name = ROOM_NAMES[target];
  return (
    <button
      type="button"
      tabIndex={open ? 0 : -1}
      onClick={() => stepRoom(dir)}
      aria-label={`${dir < 0 ? "Previous" : "Next"} room: ${name}`}
      title={name}
      data-cursor={name}
      className="group relative grid h-12 w-12 place-items-center rounded-full border border-bone/25 bg-ink/50 text-bone backdrop-blur-md transition-[transform,border-color] duration-500 ease-lux hover:border-brass/80 hover:text-brass active:scale-95"
    >
      <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25" className={`transition-transform duration-500 ease-lux ${dir < 0 ? "group-hover:-translate-x-0.5" : "rotate-180 group-hover:translate-x-0.5"}`}>
        <path d="M10 3 5 8l5 5" />
      </svg>
      {/* Neighbour's name: the cursor names it on hover; keyboard focus shows it here. */}
      <span className="label pointer-events-none absolute bottom-full mb-3 translate-y-1 whitespace-nowrap text-[10px] text-bone/80 opacity-0 transition-[opacity,transform] duration-500 ease-lux group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
        {name}
      </span>
    </button>
  );
}

export function RoomChrome() {
  const root = useRef<HTMLDivElement>(null);
  const open = useExperience((s) => s.viewScene === "room" && s.mode === "room");
  const viewRoomId = useExperience((s) => s.viewRoomId);
  const selectedId = useExperience((s) => s.selectedId);
  const loading = useExperience((s) => s.viewLoading);
  const send = useExperience((s) => s.send);
  const unit = getUnit(selectedId);
  const spec = viewRoomId ? roomViewFor(selectedId, viewRoomId) : null;
  const rooms = roomsOf(selectedId);
  const index = viewRoomId ? rooms.indexOf(viewRoomId) : -1;

  useEffect(() => {
    const t = open ? revealIn(root.current, 0.4) : revealOut(root.current);
    return () => {
      t?.kill();
    };
  }, [open]);

  return (
    <>
      {/* Decode-wait indicator: transform-only sweep, shown only if a load takes > 250ms. */}
      <div aria-hidden className={`absolute inset-x-0 top-0 z-40 h-px overflow-hidden transition-opacity duration-500 ease-lux ${loading ? "opacity-100" : "opacity-0"}`}>
        <div className="h-full w-1/3 animate-[sweep_1.4s_cubic-bezier(0.22,1,0.36,1)_infinite] bg-brass" />
      </div>

      <div ref={root} aria-hidden={!open} className={`absolute inset-0 ${open ? "" : "pointer-events-none"}`}>
        {/* Top-left, under the wordmark. */}
        <button
          data-reveal
          type="button"
          tabIndex={open ? 0 : -1}
          onClick={() => send({ type: "BACK" })}
          className="label invisible pointer-events-auto absolute left-6 top-24 flex items-center gap-3 border border-brass/70 bg-ink/60 px-5 py-3.5 text-brass backdrop-blur-md transition-[opacity,transform] duration-500 ease-lux hover:-translate-y-0.5 desk:left-14 desk:top-32 desk:px-6 desk:py-4"
        >
          <span aria-hidden>←</span> Back to floor plan <span className="hidden text-mist desk:inline">(Esc)</span>
        </button>

        {/* Bottom-left: residence + room name. */}
        <div className="pointer-events-none absolute bottom-24 left-6 right-6 desk:bottom-14 desk:left-14 desk:right-auto">
          <p data-reveal className="label invisible text-brass">
            {unit ? `Residence ${unit.floor}${unit.line} · Level ${unit.floor}` : "Residence"}
          </p>
          <h2 data-reveal className="invisible mt-3 font-display text-[44px] font-light leading-none text-bone desk:text-[64px]">
            {viewRoomId ? ROOM_NAMES[viewRoomId] : ""}
          </h2>
          <p data-reveal className="label invisible mt-4 text-mist">
            {spec?.type === "pano" ? "Drag to look around · Pinch or scroll to zoom" : "Select a point of interest"}
          </p>
        </div>

        {/* Bottom-right: walk the residence. */}
        {viewRoomId && index >= 0 && rooms.length > 1 && (
          <nav data-reveal aria-label="Rooms" className="invisible pointer-events-auto absolute bottom-6 right-6 flex items-center gap-4 desk:bottom-14 desk:right-14">
            <Arrow dir={-1} target={adjacentRoom(selectedId, viewRoomId, -1)} open={open} />
            <span className="label min-w-[4.5rem] text-center tabular-nums text-bone/70" aria-live="polite">
              <span className="text-brass">{String(index + 1).padStart(2, "0")}</span> / {String(rooms.length).padStart(2, "0")}
            </span>
            <Arrow dir={1} target={adjacentRoom(selectedId, viewRoomId, 1)} open={open} />
          </nav>
        )}
      </div>
    </>
  );
}
