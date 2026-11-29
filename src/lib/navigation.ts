/**
 * Multi-step routes for the DOM equivalents of 3D interactions (availability panel), built only
 * from the state machine's own events, so the camera, cross-fades and sound behave exactly as if
 * the 3D element had been clicked.
 */
import { isTouchPress } from "@/lib/bridge";
import type { RoomId } from "@/lib/plan";
import { useExperience } from "@/store/experience";
import { dur } from "./motion";

/**
 * A room was clicked or tapped in the plan (3D room, its label, or the panel list).
 * Mouse: enter. Touch (no hover to preview with): the first tap focuses the room, which frames
 * it and shows its label + card; a second tap on the same room enters.
 */
export function tapRoom(id: RoomId): void {
  const s = useExperience.getState();
  if (isTouchPress() && s.focusedRoomId !== id) {
    s.setFocusedRoom(id);
    s.setHoveredRoom(id);
    return;
  }
  if (s.can("ENTER_ROOM")) s.send({ type: "ENTER_ROOM", roomId: id });
  else s.setFocusedRoom(s.focusedRoomId === id ? null : id);
}

/** Open the selected residence's floor plan from wherever we are (façade or a room). */
export function openPlan(): boolean {
  const s = useExperience.getState();
  if (s.mode === "facade") return s.send({ type: "OPEN_PLAN" });
  if (s.mode === "room") return s.send({ type: "BACK" });
  return s.mode === "plan";
}

/**
 * Enter a room of the selected residence. From the plan or another room it's one event; from the
 * façade it opens the plan first, waits for the dissolve to land, then flies in as a click would.
 */
export function enterRoom(roomId: RoomId): void {
  const s = useExperience.getState();
  if (s.mode === "plan" || s.mode === "room") {
    s.send({ type: "ENTER_ROOM", roomId });
    return;
  }
  if (s.mode !== "facade" || !s.send({ type: "OPEN_PLAN" })) return;
  const unsub = useExperience.subscribe(
    (x) => x.viewScene,
    (view) => {
      if (useExperience.getState().mode !== "plan") return unsub(); // the visitor went elsewhere
      if (view !== "plan") return;
      unsub();
      // Let the plan settle for a beat before the 1.4 s flight.
      window.setTimeout(() => {
        const t = useExperience.getState();
        if (t.mode === "plan") t.send({ type: "ENTER_ROOM", roomId });
      }, dur(0.6) * 1000);
    },
  );
}
