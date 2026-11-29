"use client";

/**
 * Custom cursor (fine pointers only; touch keeps the native behaviour and never mounts this).
 * A small ring follows the pointer with heavy damping, plus a brass dot that tracks tightly.
 * Over something interactive the ring swells to 2.5× and names the action:
 *
 *   tower unit            VIEW RESIDENCE
 *   plan room (3D/label)  ENTER ROOM
 *   empty plan canvas     DRAG TO ROTATE
 *   pano canvas           DRAG TO LOOK
 *   [data-cursor="…"]     that text (DOM elements opt in)
 *   any other button/link 1.45× ring, no label
 *
 * Positions are written from the shared clock as transforms (never top/left); state changes are
 * the UI curve over 500 ms.
 */
import * as easing from "maath/easing";
import { useEffect, useRef, useState } from "react";
import { bridge } from "@/lib/bridge";
import { onMediaChange } from "@/lib/device";
import { onFrame } from "@/lib/clock";
import { isReducedMotion } from "@/lib/motion";
import { useExperience } from "@/store/experience";

type Over = { kind: "canvas" } | { kind: "ui"; label: string } | { kind: "none" };

export function Cursor() {
  const ring = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const [fine, setFine] = useState(false);
  const [over, setOver] = useState<Over>({ kind: "none" });
  const [roomType, setRoomType] = useState(bridge.roomType);
  const shownLabel = useRef("");
  const hoveredId = useExperience((s) => s.hoveredId);
  const selectedId = useExperience((s) => s.selectedId);
  const loaderDone = useExperience((s) => s.loaderDone);
  const viewScene = useExperience((s) => s.viewScene);
  const mode = useExperience((s) => s.mode);
  const planRoom = useExperience((s) => (s.viewScene === "plan" ? s.hoveredRoomId : null));

  useEffect(() => {
    const mq = window.matchMedia("(pointer: fine)");
    setFine(mq.matches);
    const onChange = () => setFine(mq.matches);
    return onMediaChange(mq, onChange);
  }, []);

  useEffect(() => {
    if (!fine) return;
    const onOver = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.tagName === "CANVAS") {
        setOver({ kind: "canvas" });
        setRoomType(bridge.roomType);
        return;
      }
      const el = t?.closest<HTMLElement>("[data-cursor], button, a, select, input");
      setOver(el ? { kind: "ui", label: el.dataset.cursor ?? "" } : { kind: "none" });
    };
    const onLeave = () => setOver({ kind: "none" });
    window.addEventListener("pointerover", onOver, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointerover", onOver);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [fine]);

  useEffect(() => {
    if (!fine) return;
    const r = { x: -100, y: -100 };
    const d = { x: -100, y: -100 };
    return onFrame((_, deltaMs) => {
      const dt = deltaMs / 1000;
      const { x, y } = bridge.pointer;
      const reduced = isReducedMotion();
      easing.damp(r, "x", x, reduced ? 0.001 : 0.14, dt);
      easing.damp(r, "y", y, reduced ? 0.001 : 0.14, dt);
      easing.damp(d, "x", x, reduced ? 0.001 : 0.03, dt);
      easing.damp(d, "y", y, reduced ? 0.001 : 0.03, dt);
      if (ring.current) ring.current.style.transform = `translate3d(${r.x}px, ${r.y}px, 0)`;
      if (dot.current) dot.current.style.transform = `translate3d(${d.x}px, ${d.y}px, 0)`;
    });
  }, [fine]);

  if (!fine) return null;

  // Context from the scene under the pointer (3D hovers win over the bare-canvas hint).
  let label = "";
  let ui = false;
  if (over.kind === "ui") {
    label = over.label;
    ui = !label;
  } else if (over.kind === "canvas") {
    if (viewScene === "tower" && hoveredId && hoveredId !== selectedId) label = "View residence";
    else if (viewScene === "plan" && planRoom) label = "Enter room";
    else if (viewScene === "plan" && mode === "plan") label = "Drag to rotate";
    else if (viewScene === "room" && mode === "room" && roomType === "pano") label = "Drag to look";
  }
  const state = label ? "label" : ui ? "ui" : "idle";
  if (label) shownLabel.current = label; // keep the text while it fades out

  return (
    <div aria-hidden className={`pointer-events-none fixed inset-0 z-[90] transition-opacity duration-500 ease-lux ${loaderDone ? "opacity-100" : "opacity-0"}`}>
      <div ref={ring} className="absolute left-0 top-0 will-change-transform">
        <div
          className={`h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border transition-[transform,border-color,background-color] duration-500 ease-lux ${
            state === "label" ? "scale-[2.5] border-brass/80 bg-brass/10" : state === "ui" ? "scale-[1.45] border-bone/60" : "scale-100 border-bone/40"
          }`}
        />
        <span
          className={`label absolute left-0 top-0 whitespace-nowrap text-[10px] text-bone transition-[transform,opacity] duration-500 ease-lux ${
            state === "label" ? "translate-x-[50px] -translate-y-1/2 opacity-100" : "translate-x-[30px] -translate-y-1/2 opacity-0"
          }`}
        >
          {shownLabel.current}
        </span>
      </div>
      <div ref={dot} className="absolute left-0 top-0 will-change-transform">
        <div className={`h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brass transition-transform duration-500 ease-lux ${state === "label" ? "scale-0" : "scale-100"}`} />
      </div>
    </div>
  );
}
