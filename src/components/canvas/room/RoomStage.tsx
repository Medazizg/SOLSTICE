"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { posePitch, roomCamera, roomViewFor } from "@/data/roomViews";
import { DEBUG } from "@/lib/debug";
import type { RoomPose } from "@/lib/plan";
import { residentRoomImages, settleRoom } from "@/lib/roomTextures";
import { useExperience } from "@/store/experience";
import { RoomView } from "./RoomView";

/**
 * Feeds RoomView from the catalogue. Always mounted (programs compile under the loader). It
 * follows `viewRoomId` (the room actually on screen), which only flips at the cross-fade swap, so
 * the outgoing room stays intact inside the snapshot. A pano opens at the render camera's pitch
 * and FOV: the same pose the plan camera just flew to.
 */
export function RoomStage() {
  const viewRoomId = useExperience((s) => s.viewRoomId) ?? "living";
  const selectedId = useExperience((s) => s.selectedId);
  const spec = roomViewFor(selectedId, viewRoomId);
  const view = useMemo(() => {
    const pose: RoomPose = roomCamera(selectedId, viewRoomId, { eye: new THREE.Vector3(), target: new THREE.Vector3(), fov: 55 });
    return { pitch: posePitch(pose), fov: pose.fov };
  }, [selectedId, viewRoomId]);

  // A room is on screen → keep it + both neighbours resident, preload them, free the rest.
  useEffect(
    () =>
      useExperience.subscribe(
        (s) => (s.viewScene === "room" ? `${s.selectedId}|${s.viewRoomId}` : null),
        (key) => {
          const s = useExperience.getState();
          if (!key || !s.viewRoomId) return;
          settleRoom(s.selectedId, s.viewRoomId);
          if (DEBUG) console.info("[room] resident:", residentRoomImages());
        },
      ),
    [],
  );

  return <RoomView roomId={spec.roomId} src={spec.src} type={spec.type} hotspots={spec.hotspots} view={view} />;
}
