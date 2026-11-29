"use client";

import { useEffect, useRef, useState } from "react";
import { getUnit } from "@/data/units";
import { ROOM_NAMES } from "@/lib/plan";
import { isSoundOn, onSoundChange, setSound } from "@/lib/sound";
import { useExperience } from "@/store/experience";
import { revealIn } from "./reveal";

/**
 * Every link resolves to a real page or section. "Residences" opens the availability drawer (the
 * href is the no-JS list); the others go to the flat /residences page. Plain <a>: the 3D app must
 * not be left through client-side navigation (it holds module-level state).
 */
const LINKS = [
  { label: "Residences", href: "/availability" },
  { label: "The tower", href: "/residences" },
  { label: "Location", href: "/residences#location" },
  { label: "FAQ", href: "/residences#faq" },
] as const;

/** Muted by default. Four hairline bars: still when off, slowly breathing when on. */
function SoundToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(isSoundOn());
    return onSoundChange(setOn);
  }, []);
  return (
    <button
      type="button"
      onClick={() => setSound(!on)}
      aria-pressed={on}
      aria-label={on ? "Sound on. Mute" : "Sound off. Unmute"}
      className="label flex h-11 items-center gap-2.5 px-2 text-bone/70 transition-opacity duration-500 ease-lux hover:text-bone"
    >
      <span aria-hidden className="flex h-3 items-end gap-[3px]">
        {[0.55, 1, 0.7, 0.85].map((h, i) => (
          <span
            key={i}
            className={`block w-px origin-bottom bg-current transition-transform duration-500 ease-lux ${on ? "animate-[eq_1.6s_ease-in-out_infinite]" : ""}`}
            style={{ height: "100%", transform: on ? undefined : "scaleY(0.2)", animationDelay: `${i * 0.21}s`, ["--h" as string]: h }}
          />
        ))}
      </span>
      <span className="hidden desk:inline">{on ? "Sound" : "Muted"}</span>
    </button>
  );
}

export function Nav() {
  const root = useRef<HTMLElement>(null);
  const loaderDone = useExperience((s) => s.loaderDone);
  const mode = useExperience((s) => s.mode);
  const selectedId = useExperience((s) => s.selectedId);
  const roomId = useExperience((s) => s.roomId);
  const availabilityOpen = useExperience((s) => s.availabilityOpen);
  const send = useExperience((s) => s.send);
  const unit = getUnit(selectedId);

  useEffect(() => {
    if (!loaderDone) return;
    const t = revealIn(root.current, 0.5);
    return () => {
      t?.kill();
    };
  }, [loaderDone]);

  return (
    <header ref={root} className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex items-center justify-between px-5 pb-6 pt-[max(1.5rem,env(safe-area-inset-top))] desk:px-14 desk:py-8">
      <button
        data-reveal
        type="button"
        onClick={() => send({ type: "HOME" })}
        className="invisible flex flex-col items-start gap-1 text-left"
        aria-label="Solstice Residences — back to tower"
      >
        <span className="font-display text-2xl font-light leading-none tracking-[0.3em] text-bone">SOLSTICE</span>
        <span className="label text-[9px] text-mist">Residences</span>
      </button>

      {/* Breadcrumb replaces the menu once a residence is in focus. */}
      <div data-reveal className="invisible hidden items-center desk:flex">
        <nav
          inert={mode !== "hero"}
          className={`flex gap-9 transition-[opacity,transform] duration-500 ease-lux ${mode === "hero" ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-1 opacity-0"}`}
        >
          {LINKS.map(({ label: l, href }) =>
            l === "Residences" ? (
              // Progressive enhancement: a real link to the no-JS list, upgraded to the drawer.
              <a
                key={l}
                href="/availability"
                onClick={(e) => {
                  e.preventDefault();
                  const st = useExperience.getState();
                  st.setAvailabilityOpen(!st.availabilityOpen);
                }}
                aria-expanded={availabilityOpen}
                className={`label transition-opacity duration-500 ease-lux hover:text-bone ${availabilityOpen ? "text-brass" : "text-bone/70"}`}
              >
                {l}
              </a>
            ) : (
              <a key={l} href={href} className="label text-bone/70 transition-opacity duration-500 ease-lux hover:text-bone">
                {l}
              </a>
            ),
          )}
        </nav>
        <div
          inert={mode === "hero"}
          className={`label absolute left-1/2 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap text-bone/80 transition-[opacity,transform] duration-500 ease-lux ${
            mode === "hero" ? "pointer-events-none translate-y-1 opacity-0" : "translate-y-0 opacity-100"
          }`}
        >
          <button type="button" onClick={() => send({ type: "HOME" })} className="text-mist transition-opacity duration-500 ease-lux hover:text-bone">
            Tower
          </button>
          <span className="text-brass">/</span>
          {mode === "plan" ? (
            <>
              <button type="button" onClick={() => send({ type: "BACK" })} className="text-mist transition-opacity duration-500 ease-lux hover:text-bone">
                {unit ? `Residence ${unit.floor}${unit.line}` : ""}
              </button>
              <span className="text-brass">/</span>
              <span>Floor plan</span>
            </>
          ) : mode === "room" ? (
            <>
              <span className="text-mist">{unit ? `Residence ${unit.floor}${unit.line}` : ""}</span>
              <span className="text-brass">/</span>
              <button type="button" onClick={() => send({ type: "BACK" })} className="text-mist transition-opacity duration-500 ease-lux hover:text-bone">
                Floor plan
              </button>
              <span className="text-brass">/</span>
              <span>{roomId ? ROOM_NAMES[roomId] : ""}</span>
            </>
          ) : (
            <span>{unit ? `Residence ${unit.floor}${unit.line}` : ""}</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-0 desk:gap-5">
        {/* The menu hides outside the hero; the residence list must stay one keystroke away.
            Sits first so its reserved space in the hero reads as spacing. */}
        <button
          data-reveal
          type="button"
          tabIndex={mode === "hero" ? -1 : 0}
          aria-hidden={mode === "hero"}
          onClick={() => useExperience.getState().setAvailabilityOpen(!availabilityOpen)}
          aria-expanded={availabilityOpen}
          aria-label="Residences: availability list"
          className={`label invisible flex h-11 items-center px-2 transition-[opacity,transform] duration-500 ease-lux hover:text-bone ${availabilityOpen ? "text-brass" : "text-bone/70"} ${mode === "hero" ? "pointer-events-none !opacity-0" : ""}`}
        >
          <svg aria-hidden width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" strokeWidth="1" className="desk:hidden">
            <path d="M0 1.5h16M0 6h16M0 10.5h16" />
          </svg>
          <span className="hidden desk:inline">Residences</span>
        </button>
        <div data-reveal className="invisible flex items-center">
          <SoundToggle />
        </div>
        <a
          data-reveal
          href="/residences#book"
          className="label invisible border border-brass/60 px-3 py-3 text-brass transition-[opacity,transform] duration-500 ease-lux hover:-translate-y-0.5 desk:px-5"
        >
          Enquire
        </a>
      </div>
    </header>
  );
}
