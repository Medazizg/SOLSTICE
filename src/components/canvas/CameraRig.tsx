"use client";

/**
 * CameraRig — the ONLY writer of camera transforms, and only inside useFrame.
 *
 *   store transition ─▶ GSAP tweens proxy.t 0→1 (power2.inOut, 1.2–1.8s)
 *   useFrame: desired = mixPose(fromSnapshot, liveDestination, proxy.t)   (cylindrical)
 *             camera  = damp3(camera, desired)                            (frame-rate independent)
 *
 * The destination is re-evaluated every frame (hero keeps orbiting, facade re-fits on resize),
 * and interrupting a flight snapshots the *actual* camera as the new origin — never a jump.
 */
import { useFrame, useThree } from "@react-three/fiber";
import gsap from "gsap";
import * as easing from "maath/easing";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { bridge } from "@/lib/bridge";
import {
  towerTop,
  facadePose,
  heroRadius,
  makePose,
  mixPose,
  poseFromCamera,
  poseToPosition,
} from "@/lib/layout";
import { TIERS } from "@/lib/quality";
import { DUR, EASE_CAMERA, dur, isReducedMotion } from "@/lib/motion";
import { PLAN_ORIGIN, type RoomId, type RoomPose, getPlanLayout, roomPose } from "@/lib/plan";
import { landingFov, roomViewFor } from "@/data/roomViews";
import { loadRoomView } from "@/lib/roomTextures";
import { requestCrossfade } from "./Crossfade";
import { PLAN_FOV, fitRadius, orbit, orbitCamera, resetOrbit, stepOrbit } from "@/lib/planOrbit";
import { stepGesture, towerGesture } from "@/lib/towerGesture";
import { type ViewScene, useExperience } from "@/store/experience";

const TOWER_FOV = 30;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const ROOM_FLIGHT_S = 1.4; // dollhouse ⇄ room eye
const HERO_SPEED = 0.032; // rad/s ≈ one revolution every 3¼ minutes — "slow and heavy"
const START_THETA = 0.62; // opens on the A/B ocean corner

type Destination = "intro" | "hero" | "facade";

export function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);

  const st = useMemo(
    () => ({
      from: makePose(),
      dest: makePose(),
      desired: makePose(),
      hero: makePose(),
      lookAt: new THREE.Vector3(0, towerTop() * 0.5, 0),
      desiredPos: new THREE.Vector3(),
      gesturePan: new THREE.Vector3(),
      parallax: new THREE.Vector2(),
      parallaxTarget: new THREE.Vector2(),
      scroll: { v: 0 },
      heroTheta: START_THETA,
      heroSpeed: { v: 0 },
      destination: "intro" as Destination,
      initialised: false,
      view: "tower" as ViewScene,
      snap: false,
      planTarget: new THREE.Vector3(),
      planCenter: new THREE.Vector3(),
      // Plan camera flights (dollhouse ⇄ room eye). GSAP drives flight.t; useFrame reads it.
      heroShift: { v: 0.24 }, // NDC offset of the hero framing (damped)
      rightInset: { v: 0.28 }, // facade framing: viewport fraction taken by right-hand UI (damped)
      planMode: "orbit" as "orbit" | "flyIn" | "flyOut",
      flight: { t: 0 },
      fromPos: new THREE.Vector3(),
      fromTarget: new THREE.Vector3(),
      fromFov: PLAN_FOV,
      pose: { eye: new THREE.Vector3(), target: new THREE.Vector3(), fov: PLAN_FOV } as RoomPose,
    }),
    [],
  );
  const proxy = useRef({ t: 0 }); // GSAP animates this; useFrame reads it.

  const heroPose = (out = st.hero) => {
    const s = st.scroll.v;
    out.theta = st.heroTheta;
    out.radius = heroRadius(camera.fov, camera.aspect) * (1 - 0.14 * s);
    const top = towerTop();
    out.y = THREE.MathUtils.lerp(top * 0.56, top * 0.2, s);
    out.target.set(0, THREE.MathUtils.lerp(top * 0.5, top * 0.42, s), 0);
    // Wide screens: aim left of the axis so the tower sits right-of-centre, clear of the headline.
    // Offset is expressed in NDC (0.24) so it holds at any radius/aspect.
    if (camera.aspect > 1.15) {
      const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
      // Drawer open → tower slides left of centre so the panel never buries it.
      const k = -out.radius * Math.tan(hHalf) * st.heroShift.v;
      out.target.x += Math.cos(out.theta) * k; // camera-right = (cosθ, 0, −sinθ)
      out.target.z += -Math.sin(out.theta) * k;
    } else if (camera.aspect < 0.8) {
      // Portrait: back off and aim low so the tower lives in the top ~55%, above the copy.
      out.radius *= 1.7;
      out.y = out.target.y;
      out.target.y -= out.radius * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * 0.42;
    }
    return out;
  };

  /** Loader push-in origin: the hero shot, from much further back and a little higher, same bearing. */
  const introPose = (out = st.from) => {
    heroPose(out);
    out.theta -= 0.08; // a breath of drift so the push-in isn't perfectly axial
    out.radius *= 1.65;
    out.y += towerTop() * 0.16;
    return out;
  };

  const startFlight = (destination: Destination, duration: number, ease: string) => {
    poseFromCamera(camera.position, st.lookAt, st.from); // origin = where the camera really is
    st.destination = destination;
    proxy.current.t = 0;
    gsap.to(proxy.current, { t: 1, duration: dur(duration), ease, overwrite: true });
  };

  /** Snapshot the live camera as the origin of a plan flight. */
  const captureFrom = () => {
    st.fromPos.copy(camera.position);
    st.fromTarget.copy(st.lookAt);
    st.fromFov = camera.fov;
  };

  /** Dollhouse → room eye (1.4s), THEN cross-fade once the room image is decoded + uploaded. */
  const flyIn = (roomId: RoomId) => {
    captureFrom();
    const unitId = useExperience.getState().selectedId;
    roomPose(getPlanLayout(unitId), roomId, st.pose);
    // Land on the FOV the image will actually show (a cover-fitted still is cropped on wide screens).
    st.pose.fov = landingFov(roomViewFor(unitId, roomId).type, st.pose.fov, camera.aspect);
    st.planMode = "flyIn";
    bridge.planFlight = true;
    const ready = loadRoomView(unitId, roomId); // decode in parallel with the flight
    st.flight.t = 0;
    gsap.to(st.flight, {
      t: 1,
      duration: dur(ROOM_FLIGHT_S),
      ease: EASE_CAMERA,
      overwrite: true,
      onComplete: () => {
        const s = useExperience.getState();
        if (s.mode === "room" && s.roomId === roomId) requestCrossfade("room", roomId, ready);
      },
    });
  };

  /** Current camera (room eye, or an aborted fly-in) → the live orbit pose. */
  const flyOut = () => {
    captureFrom();
    st.planMode = "flyOut";
    bridge.planFlight = true;
    st.flight.t = 0;
    gsap.to(st.flight, {
      t: 1,
      duration: dur(ROOM_FLIGHT_S),
      ease: EASE_CAMERA,
      overwrite: true,
      onComplete: () => {
        st.planMode = "orbit";
        bridge.planFlight = false;
      },
    });
  };

  useEffect(() => {
    // Intro reveal fires the moment the loader finishes fading.
    const unsubLoader = useExperience.subscribe(
      (s) => s.loaderDone,
      (done) => {
        if (done) startFlight("hero", DUR.cameraIntro, EASE_CAMERA); // 2.5 s push-in under the 900 ms fade
      },
    );
    const unsubMachine = useExperience.subscribe(
      (s) => s.transitionId,
      () => {
        const s = useExperience.getState();
        if (s.transition === "flythrough" && s.mode === "room" && s.roomId) {
          flyIn(s.roomId);
          return;
        }
        // Back pressed mid fly-in: the dollhouse is still on screen → just fly back out.
        if (s.mode === "plan" && st.view === "plan" && st.planMode === "flyIn") {
          flyOut();
          return;
        }
        if (s.transition !== "camera") return;
        if (s.mode === "hero") {
          // Resume the orbit from the current azimuth so the return flight never swings around.
          st.heroTheta = Math.atan2(camera.position.x, camera.position.z);
          st.heroSpeed.v = 0;
          startFlight("hero", DUR.cameraFar, EASE_CAMERA);
        } else if (s.mode === "facade") {
          const neighbour = s.prevMode === "facade";
          startFlight("facade", neighbour ? DUR.cameraNear : DUR.camera, EASE_CAMERA);
        }
      },
    );
    return () => {
      unsubLoader();
      unsubMachine();
      gsap.killTweensOf(proxy.current);
      gsap.killTweensOf(st.flight);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1); // a backgrounded tab must not teleport the camera
    const s = useExperience.getState();
    const reduced = isReducedMotion();

    // ── scene swap (only ever happens under the cross-fade snapshot) → snap, don't fly ──
    if (s.viewScene !== st.view) {
      const prevView = st.view;
      st.view = s.viewScene;
      st.snap = true;
      // Interior eye poses sit < 1 m from walls: tighten the clip range off the tower.
      camera.near = st.view === "tower" ? 1 : 0.1;
      camera.far = st.view === "tower" ? 6000 : 600;
      camera.fov = st.view === "tower" ? TOWER_FOV : PLAN_FOV;
      camera.updateProjectionMatrix();
      if (st.view === "plan" && prevView === "room" && s.viewRoomId) {
        // Back from a room: start exactly on the room's eye (= the still), then fly out.
        roomPose(getPlanLayout(s.selectedId), s.viewRoomId, st.pose);
        st.pose.fov = landingFov(roomViewFor(s.selectedId, s.viewRoomId).type, st.pose.fov, camera.aspect);
        camera.position.copy(st.pose.eye);
        st.lookAt.copy(st.pose.target);
        camera.fov = st.pose.fov;
        camera.updateProjectionMatrix();
        camera.lookAt(st.lookAt);
        st.snap = false;
        flyOut();
      } else if (st.view === "plan") {
        const layout = getPlanLayout(s.selectedId);
        resetOrbit(st.planCenter.copy(PLAN_ORIGIN).setY(PLAN_ORIGIN.y + 0.6), fitRadius(layout.diag, PLAN_FOV, camera.aspect));
        st.planMode = "orbit";
        bridge.planFlight = false;
      } else if (st.view === "room") {
        gsap.killTweensOf(st.flight);
        st.planMode = "orbit";
        bridge.planFlight = false;
      } else {
        // Back on the tower: land exactly on the live destination for the current mode.
        gsap.killTweensOf(proxy.current);
        proxy.current.t = 1;
        st.destination = s.mode === "hero" ? "hero" : "facade"; // hero orbit resumes where it paused
      }
    }

    // ── ROOM: RoomView owns its own camera; the main camera parks on the room eye. ──
    if (st.view === "room") return;

    // ── PLAN: constrained orbit with inertia, or a flight to/from a room eye ──
    if (st.view === "plan") {
      orbit.fit = fitRadius(getPlanLayout(s.selectedId).diag, PLAN_FOV, camera.aspect);
      if (st.planMode !== "flyIn") stepOrbit(delta, reduced);
      orbitCamera(PLAN_FOV, camera.aspect, st.desiredPos, st.planTarget);

      if (st.planMode !== "orbit") {
        // Pure GSAP curve, no extra damping: the landing frame must equal the saved pose.
        const t = st.flight.t;
        const toPos = st.planMode === "flyIn" ? st.pose.eye : st.desiredPos;
        const toTarget = st.planMode === "flyIn" ? st.pose.target : st.planTarget;
        const toFov = st.planMode === "flyIn" ? st.pose.fov : PLAN_FOV;
        camera.position.lerpVectors(st.fromPos, toPos, t);
        st.lookAt.lerpVectors(st.fromTarget, toTarget, t);
        const fov = st.fromFov + (toFov - st.fromFov) * t;
        if (Math.abs(camera.fov - fov) > 1e-3) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
        camera.lookAt(st.lookAt);
        return;
      }
      if (camera.fov !== PLAN_FOV) {
        camera.fov = PLAN_FOV;
        camera.updateProjectionMatrix();
      }
      if (st.snap) {
        camera.position.copy(st.desiredPos);
        st.lookAt.copy(st.planTarget);
        st.snap = false;
      } else {
        // Light smoothing on top of the orbit model: drags feel weighted, never laggy.
        easing.damp3(camera.position, st.desiredPos, reduced ? 0.001 : 0.08, delta);
        easing.damp3(st.lookAt, st.planTarget, reduced ? 0.001 : 0.08, delta);
      }
      camera.lookAt(st.lookAt);
      return;
    }

    const inHero = s.mode === "hero" && st.destination !== "facade";
    easing.damp(st.heroShift, "v", s.availabilityOpen ? -0.3 : 0.24, reduced ? 0.001 : 0.6, delta);

    // Scroll only shapes the hero shot; damped so wheel ticks never step the camera.
    easing.damp(st.scroll, "v", inHero ? bridge.scroll : st.scroll.v, reduced ? 0.001 : 0.35, delta);

    // Auto-rotate (eases in after every arrival instead of starting at full speed).
    const spinning = inHero && s.loaderDone && !reduced && TIERS[s.quality].autoRotate; // low tier: still
    easing.damp(st.heroSpeed, "v", spinning ? HERO_SPEED : 0, 1.6, delta);
    st.heroTheta += st.heroSpeed.v * delta;

    // Destination pose, evaluated live.
    // Right-hand UI width as a viewport fraction (drawer 460px / detail panel 400px), damped so
    // opening the drawer slides the composition instead of jumping it.
    const insetPx = s.availabilityOpen ? 476 : s.mode === "facade" ? 400 : 0;
    // Portrait phones: bottom sheets, nothing on the right. Landscape phones (≤ 500 px tall): the
    // detail sheet docks right at min(380 px, 46 vw) (`short:` in globals.css), so frame left of it.
    const sidePanels = size.width >= 768 && size.height > 500;
    const landscapePhone = size.height <= 500 && size.width > size.height;
    const inset = sidePanels
      ? insetPx / size.width
      : landscapePhone && s.mode === "facade" && !s.availabilityOpen
        ? Math.min(380, size.width * 0.46) / size.width
        : 0;
    easing.damp(st.rightInset, "v", inset, reduced ? 0.001 : 0.55, delta);
    if (st.destination === "facade" && s.selectedId) facadePose(s.selectedId, camera.fov, camera.aspect, st.dest, st.rightInset.v);
    else heroPose(st.dest);

    if (!s.loaderDone && st.destination === "intro") introPose(st.from);
    mixPose(st.from, st.dest, st.destination === "intro" ? 0 : proxy.current.t, st.desired);

    // Pointer parallax — strong in hero, a breath in facade.
    const amp = s.mode === "hero" ? 1 : 0.22;
    st.parallaxTarget.set(bridge.pointer.active && !reduced ? bridge.pointer.nx * amp : 0, bridge.pointer.active && !reduced ? bridge.pointer.ny * amp : 0);
    easing.damp2(st.parallax, st.parallaxTarget, 0.7, delta);
    st.desired.theta += st.parallax.x * 0.045;
    st.desired.y += st.parallax.y * (s.mode === "hero" ? 5 : 0.8);

    // Façade gestures (TowerControls): orbit the axis, raise the eye, dolly and pan, on top of the framing.
    const g = towerGesture;
    const gestured = s.mode === "facade" && st.destination === "facade";
    if (gestured) {
      stepGesture(delta, reduced);
      st.desired.theta += g.theta;
      st.desired.target.applyAxisAngle(Y_AXIS, g.theta); // aim turns with the eye: a true orbit of the building
    }
    poseToPosition(st.desired, st.desiredPos);
    if (gestured && (g.theta !== 0 || g.lift !== 0 || g.panX !== 0 || g.panY !== 0 || g.zoom !== 1)) {
      const dist = st.desiredPos.distanceTo(st.desired.target);
      st.desiredPos.y += g.lift * dist;
      st.desiredPos.sub(st.desired.target).multiplyScalar(g.zoom).add(st.desired.target);
      const th = st.desired.theta; // camera-right = (cosθ, 0, −sinθ)
      st.gesturePan.set(Math.cos(th) * g.panX * dist, g.panY * dist, -Math.sin(th) * g.panX * dist);
      st.desiredPos.add(st.gesturePan);
      st.desired.target.add(st.gesturePan);
    }
    if (!st.initialised || st.snap) {
      // First frame / scene swap: place, don't fly — loader or dissolve is covering us.
      camera.position.copy(st.desiredPos);
      st.lookAt.copy(st.desired.target);
      st.initialised = true;
      st.snap = false;
    } else {
      const smooth = reduced ? 0.001 : 0.14;
      easing.damp3(camera.position, st.desiredPos, smooth, delta);
      easing.damp3(st.lookAt, st.desired.target, smooth, delta);
    }
    camera.lookAt(st.lookAt);
  });

  return null;
}
