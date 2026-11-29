"use client";

/**
 * Panorama look input → the mutable look model (lib/roomLook). Never touches a camera.
 * Grab-style drag (the image follows the finger 1:1 at the current FOV), release inertia,
 * wheel / pinch zoom. Stills need no input: they Ken-Burns on their own.
 */
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { bridge } from "@/lib/bridge";
import { FOV_MAX, FOV_MIN, look, pitchLimit, touchLook } from "@/lib/roomLook";
import { useExperience } from "@/store/experience";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const DEG = Math.PI / 180;

export function RoomControls() {
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let samples: { t: number; yaw: number; pitch: number }[] = [];
    let pinch = 0;

    const live = () => {
      const s = useExperience.getState();
      return s.viewScene === "room" && s.mode === "room" && bridge.roomType === "pano";
    };
    const pinchDist = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    const down = (e: PointerEvent) => {
      if (!live() || e.button > 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      touchLook();
      if (pointers.size === 1) {
        look.dragging = true;
        look.yawVel = 0;
        look.pitchVel = 0;
        samples = [{ t: e.timeStamp, yaw: look.yaw, pitch: look.pitch }];
      } else if (pointers.size === 2) {
        pinch = pinchDist();
      }
    };

    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      touchLook();
      if (pointers.size >= 2) {
        const d = pinchDist();
        if (pinch > 0 && d > 0) look.fovTarget = clamp(look.fovTarget * (pinch / d), FOV_MIN, FOV_MAX);
        pinch = d;
        return;
      }
      // Radians per pixel at the current vertical FOV → the image tracks the pointer.
      const k = (look.fov * DEG) / Math.max(1, el.clientHeight);
      look.yaw -= dx * k;
      look.pitch = clamp(look.pitch + dy * k, -pitchLimit(), pitchLimit());
      samples.push({ t: e.timeStamp, yaw: look.yaw, pitch: look.pitch });
      while (samples.length > 2 && e.timeStamp - (samples[0]?.t ?? 0) > 90) samples.shift();
    };

    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (pointers.size < 2) pinch = 0;
      if (pointers.size > 0 || !look.dragging) return;
      look.dragging = false;
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (!first || !last || e.timeStamp - last.t > 60) return;
      const dt = (last.t - first.t) / 1000;
      if (dt < 0.008) return;
      look.yawVel = clamp((last.yaw - first.yaw) / dt, -4, 4);
      look.pitchVel = clamp((last.pitch - first.pitch) / dt, -2.5, 2.5);
    };

    const wheel = (e: WheelEvent) => {
      if (!live()) return;
      e.preventDefault();
      touchLook();
      look.fovTarget = clamp(look.fovTarget * Math.exp(e.deltaY * 0.001), FOV_MIN, FOV_MAX);
    };

    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [gl]);

  return null;
}
