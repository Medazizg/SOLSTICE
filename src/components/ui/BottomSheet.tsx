"use client";

/**
 * Phone layout for the side panels: on phones (narrow, or short = landscape; PHONE_MQ) they become bottom sheets.
 *
 *   collapsed  only the "peek" shows: everything down to the element marked [data-sheet-peek]
 *   expanded   the whole panel
 *   drag       the handle (or the peek area) follows the finger 1:1; release snaps by position
 *              and fling velocity; tapping the handle toggles. A `dismissible` sheet (the
 *              availability list) closes when flung down from expanded.
 *
 * Only transform is written (no layout), and the snap uses the UI curve over 500 ms. On wider
 * screens the hook does nothing: the panel keeps its desktop placement.
 */
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { PHONE_MQ, onMediaChange } from "@/lib/device";

const MQ = PHONE_MQ;

export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(MQ);
    const on = () => setPhone(mq.matches);
    on();
    return onMediaChange(mq, on);
  }, []);
  return phone;
}

interface Options {
  open: boolean;
  /** Start expanded (the availability list) instead of peeking. */
  startExpanded?: boolean;
  /** Fling down from expanded closes it. */
  onDismiss?: () => void;
}

export function useBottomSheet<T extends HTMLElement>({ open, startExpanded = false, onDismiss }: Options) {
  const ref = useRef<T>(null);
  const phone = useIsPhone();
  const [expanded, setExpanded] = useState(startExpanded);
  const drag = useRef<{ id: number; y0: number; base: number; last: number; t: number; v: number; moved: number } | null>(null);

  /** Collapsed offset: everything below the peek marker slides off-screen. */
  const collapsedOffset = useCallback(() => {
    const el = ref.current;
    if (!el) return 0;
    const peek = el.querySelector<HTMLElement>("[data-sheet-peek]");
    if (!peek) return 0;
    const top = el.getBoundingClientRect().top - (currentY(el) ?? 0);
    const bottom = peek.getBoundingClientRect().bottom - (currentY(el) ?? 0);
    return Math.max(0, el.offsetHeight - (bottom - top) - 16);
  }, []);

  const place = useCallback(
    (y: number, animate: boolean) => {
      const el = ref.current;
      if (!el) return;
      el.style.transition = animate ? "transform 500ms cubic-bezier(0.22, 1, 0.36, 1), opacity 600ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
      el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      el.dataset.sheetY = String(y);
    },
    [],
  );

  // Re-seat on open / expand / content or viewport changes.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!phone) {
      el.style.transform = "";
      el.style.transition = "";
      delete el.dataset.sheetY;
      return;
    }
    const seat = () => place(!open ? el.offsetHeight + 24 : expanded ? 0 : collapsedOffset(), true);
    seat();
    const ro = new ResizeObserver(() => {
      if (!drag.current) seat();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [phone, open, expanded, place, collapsedOffset]);

  // Every fresh open starts in its default state.
  useEffect(() => {
    if (open) setExpanded(startExpanded);
  }, [open, startExpanded]);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (!phone || !ref.current) return;
    // Presses that start on a control are that control's (Close, chips…), not a drag.
    const control = (e.target as HTMLElement).closest("button, a, input, select, textarea");
    if (control && !control.hasAttribute("data-sheet-grab")) return;
    drag.current = { id: e.pointerId, y0: e.clientY, base: currentY(ref.current) ?? 0, last: e.clientY, t: e.timeStamp, v: 0, moved: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dt = Math.max(1, e.timeStamp - d.t);
    d.v = (e.clientY - d.last) / dt; // px/ms, + = down
    d.last = e.clientY;
    d.t = e.timeStamp;
    d.moved = Math.max(d.moved, Math.abs(e.clientY - d.y0));
    // Rubber-band above the top: the sheet never detaches from the screen edge.
    const y = d.base + (e.clientY - d.y0);
    place(y < 0 ? y * 0.25 : y, false);
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.moved < 6) {
      // A tap on the handle toggles.
      setExpanded((x) => !x);
      place(expanded ? collapsedOffset() : 0, true);
      return;
    }
    const y = currentY(ref.current) ?? 0;
    const collapsed = collapsedOffset();
    if (onDismiss && (d.v > 0.9 || y > collapsed + 80 || (collapsed === 0 && y > 140))) {
      onDismiss();
      return;
    }
    const goExpanded = d.v < -0.4 ? true : d.v > 0.4 ? false : y < collapsed / 2;
    setExpanded(goExpanded);
    place(goExpanded ? 0 : collapsed, true);
  };

  const handleProps = phone
    ? {
        onPointerDown,
        onPointerMove,
        onPointerUp,
        onPointerCancel: onPointerUp,
        style: { touchAction: "none" as const },
      }
    : {};

  return { ref, phone, expanded, setExpanded, handleProps };
}

function currentY(el: HTMLElement | null): number | null {
  if (!el?.dataset.sheetY) return null;
  return Number(el.dataset.sheetY);
}

/** The grab bar. Also a button, so keyboard and screen-reader users can expand / collapse. */
export function SheetHandle({
  expanded,
  onToggle,
  label,
  handleProps,
  className = "-mx-5 -mt-5 mb-1",
}: {
  expanded: boolean;
  onToggle: () => void;
  label: string;
  handleProps: object;
  className?: string;
}) {
  return (
    <div {...handleProps} className={`${className} flex justify-center pb-2 pt-3 desk:hidden`}>
      <button
        type="button"
        data-sheet-grab
        aria-expanded={expanded}
        aria-label={`${expanded ? "Collapse" : "Expand"} ${label}`}
        onClick={(e) => {
          // Pointer taps are handled by the drag logic; this path is keyboard / assistive tech.
          if (e.detail === 0) onToggle();
        }}
        className="grid h-6 w-16 place-items-center"
      >
        <span className="block h-1 w-10 rounded-full bg-bone/30" />
      </button>
    </div>
  );
}
