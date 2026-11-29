/**
 * Gradient stand-ins for room renders, painted in code, so the room state runs before any
 * render exists. Same aspect as the real deliverables (16:9 still, 2:1 equirect pano), so cover
 * fit, Ken Burns, hotspots and the landing FOV all behave exactly as they will with real files.
 * Each carries a caption with the path its real render belongs at.
 */
import * as THREE from "three";
import { RENDER_SIZE, type RoomViewType, renderPathFor } from "@/data/roomViews";
import type { Line } from "@/data/units";
import { ROOM_NAMES, type RoomId } from "./plan";

interface Palette {
  ceiling: string;
  wall: string;
  wallShade: string;
  floor: string;
  floorLine: string;
  skyTop: string;
  skyLow: string;
  sea: string;
}

const PALETTES: Record<RoomId, Palette> = {
  living: { ceiling: "#ebe5dc", wall: "#d8cfc3", wallShade: "#b9ad9e", floor: "#a8866a", floorLine: "#8d6f56", skyTop: "#6f86a3", skyLow: "#e9c6a0", sea: "#4f6c86" },
  terrace: { ceiling: "#7d92ad", wall: "#cdc4b6", wallShade: "#aa9f90", floor: "#948a7f", floorLine: "#7a7168", skyTop: "#5f7899", skyLow: "#efc89c", sea: "#47637e" },
  primary: { ceiling: "#ebe4da", wall: "#d4c8ba", wallShade: "#b3a594", floor: "#a07d61", floorLine: "#86684f", skyTop: "#7388a2", skyLow: "#e6c3a0", sea: "#526f88" },
  bath: { ceiling: "#ede8e0", wall: "#d9cdbb", wallShade: "#b9aa95", floor: "#c4b49e", floorLine: "#a89880", skyTop: "#7b8fa6", skyLow: "#e8cbaa", sea: "#56728a" },
  bedroom2: { ceiling: "#e9e8e4", wall: "#cfd0cc", wallShade: "#abaca7", floor: "#a8866a", floorLine: "#8d6f56", skyTop: "#6c8bab", skyLow: "#dcc6ad", sea: "#4d6d8a" },
};

function lin(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

/** Sky + sea seen through an opening (x, y, w, h), horizon at `hy`. */
function view(ctx: CanvasRenderingContext2D, p: Palette, x: number, y: number, w: number, h: number, hy: number): void {
  ctx.fillStyle = lin(ctx, 0, y, 0, hy, [
    [0, p.skyTop],
    [1, p.skyLow],
  ]);
  ctx.fillRect(x, y, w, hy - y);
  ctx.fillStyle = lin(ctx, 0, hy, 0, y + h, [
    [0, p.sea],
    [1, "#2f4458"],
  ]);
  ctx.fillRect(x, hy, w, y + h - hy);
}

function caption(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lines: string[], align: CanvasTextAlign): void {
  ctx.save();
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "rgba(20,22,26,0.55)";
  ctx.font = `300 ${Math.round(34 * s)}px Georgia, "Times New Roman", serif`;
  ctx.fillText(lines[0] ?? "", x, y);
  ctx.font = `500 ${Math.round(13 * s)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillStyle = "rgba(20,22,26,0.5)";
  lines.slice(1).forEach((l, i) => ctx.fillText(l.toUpperCase(), x, y + (26 + i * 20) * s));
  ctx.restore();
}

/** One-step perspective room for a 16:9 still: back wall, window, floor planks, vignette. */
function paintStill(ctx: CanvasRenderingContext2D, W: number, H: number, p: Palette): void {
  const vx = W * 0.5;
  const vy = H * 0.5;
  const bx0 = W * 0.26;
  const bx1 = W * 0.74;
  const by0 = H * 0.24;
  const by1 = H * 0.68;
  const quad = (pts: [number, number][], fill: string | CanvasGradient) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  quad([[0, 0], [W, 0], [bx1, by0], [bx0, by0]], lin(ctx, 0, 0, 0, by0, [[0, p.wallShade], [1, p.ceiling]]));
  quad([[0, 0], [bx0, by0], [bx0, by1], [0, H]], lin(ctx, 0, 0, bx0, 0, [[0, p.wallShade], [1, p.wall]]));
  quad([[W, 0], [bx1, by0], [bx1, by1], [W, H]], lin(ctx, W, 0, bx1, 0, [[0, p.wallShade], [1, p.wall]]));
  quad([[0, H], [bx0, by1], [bx1, by1], [W, H]], lin(ctx, 0, by1, 0, H, [[0, p.floor], [1, p.floorLine]]));
  ctx.fillStyle = p.wall;
  ctx.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
  // Window over a sill on the back wall, with a soft spill of light onto the floor.
  const wx0 = W * 0.31;
  const wx1 = W * 0.6;
  const wy0 = H * 0.28;
  const wy1 = H * 0.6;
  view(ctx, p, wx0, wy0, wx1 - wx0, wy1 - wy0, H * 0.47);
  ctx.strokeStyle = "rgba(40,36,32,0.55)";
  ctx.lineWidth = Math.max(2, W * 0.002);
  ctx.strokeRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
  ctx.beginPath();
  ctx.moveTo((wx0 + wx1) / 2, wy0);
  ctx.lineTo((wx0 + wx1) / 2, wy1);
  ctx.stroke();
  quad([[wx0, by1], [wx1, by1], [W * 0.66, H], [W * 0.18, H]], "rgba(255,236,205,0.12)");
  // Floor planks converge on the vanishing point (clipped to the floor).
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(bx0, by1);
  ctx.lineTo(bx1, by1);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = p.floorLine;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = Math.max(1, W * 0.0008);
  for (let i = -14; i <= 14; i++) {
    const x = vx + i * W * 0.075;
    ctx.beginPath();
    ctx.moveTo(vx + (x - vx) * ((by1 - vy) / (H - vy)), by1);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Equirect room seen from eye height (1.55 m) about 4 m from the walls: the ceiling line sits
 * ~17° above the horizon (v ≈ 0.405) and the floor line ~21° below (v ≈ 0.617). Corners at 45°
 * steps, floor-to-ceiling glazing straight ahead (u = 0.5 is where the app opens the pano). A
 * terrace is open sky on three sides, with a glass balustrade and the façade behind.
 */
function paintPano(ctx: CanvasRenderingContext2D, W: number, H: number, p: Palette, open: boolean): void {
  const vC = H * 0.405;
  const vF = H * 0.617;
  const g0 = W * (open ? 0.15 : 0.4);
  const g1 = W * (open ? 0.85 : 0.6);
  ctx.fillStyle = lin(ctx, 0, 0, 0, vC, [[0, p.wallShade], [1, p.ceiling]]);
  ctx.fillRect(0, 0, W, vC);
  ctx.fillStyle = lin(ctx, 0, vC, 0, vF, [[0, p.wall], [1, p.wallShade]]);
  ctx.fillRect(0, vC, W, vF - vC);
  ctx.fillStyle = lin(ctx, 0, vF, 0, H, [[0, p.floor], [1, p.floorLine]]);
  ctx.fillRect(0, vF, W, H - vF);
  if (open) {
    view(ctx, p, g0, 0, g1 - g0, vF, H * 0.5);
    // Glass balustrade: 1.05 m rail ≈ 7° below the eye.
    const vR = H * 0.54;
    ctx.fillStyle = "rgba(205,222,236,0.16)";
    ctx.fillRect(g0, vR, g1 - g0, vF - vR);
  } else {
    view(ctx, p, g0, vC + H * 0.006, g1 - g0, vF - vC - H * 0.008, H * 0.5);
    ctx.strokeStyle = "rgba(40,36,32,0.5)";
    ctx.lineWidth = Math.max(2, W * 0.0015);
    for (const x of [g0, (g0 + g1) / 2, g1]) {
      ctx.beginPath();
      ctx.moveTo(x, vC);
      ctx.lineTo(x, vF);
      ctx.stroke();
    }
    // Daylight spilling onto the floor in front of the glass.
    ctx.fillStyle = lin(ctx, 0, vF, 0, H * 0.8, [[0, "rgba(255,236,205,0.18)"], [1, "rgba(255,236,205,0)"]]);
    ctx.fillRect(g0, vF, g1 - g0, H * 0.8 - vF);
  }
  ctx.strokeStyle = "rgba(40,36,32,0.3)";
  ctx.lineWidth = Math.max(1, W * 0.001);
  for (const u of [0.125, 0.375, 0.625, 0.875]) {
    if (W * u > g0 && W * u < g1) continue;
    ctx.beginPath();
    ctx.moveTo(W * u, vC);
    ctx.lineTo(W * u, vF);
    ctx.stroke();
  }
  // Planks run towards the nadir → vertical lines in equirect.
  ctx.strokeStyle = p.floorLine;
  ctx.globalAlpha = 0.3;
  for (let i = 0; i < 96; i++) {
    ctx.beginPath();
    ctx.moveTo((W * i) / 96, vF);
    ctx.lineTo((W * i) / 96, H);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** ±1.5/255 noise so the long gradients never band. */
function dither(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  let seed = 1234567;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const n = ((seed >>> 24) / 255 - 0.5) * 3;
    d[i] = (d[i] ?? 0) + n;
    d[i + 1] = (d[i + 1] ?? 0) + n;
    d[i + 2] = (d[i + 2] ?? 0) + n;
  }
  ctx.putImageData(img, 0, 0);
}

function vignette(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.55);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.28)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** `placeholder:<line>:<roomId>:<type>` → its parts, or null for a real URL. */
export function parsePlaceholder(src: string): { line: Line; roomId: RoomId; type: RoomViewType } | null {
  const m = /^placeholder:([A-D]):(\w+):(still|pano)$/.exec(src);
  if (!m) return null;
  return { line: m[1] as Line, roomId: m[2] as RoomId, type: m[3] as RoomViewType };
}

/**
 * Paint a placeholder. Stills are drawn at ¾ of the deliverable size and panos at ½ (halved again on the low tier), which is
 * plenty for gradients and keeps generation ~10 ms.
 */
export function makePlaceholderTexture(line: Line, roomId: RoomId, type: RoomViewType, half: boolean): THREE.CanvasTexture {
  const size = RENDER_SIZE[type];
  const k = type === "pano" ? (half ? 0.25 : 0.5) : half ? 0.375 : 0.75;
  const W = Math.round(size.w * k);
  const H = Math.round(size.h * k);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  const p = PALETTES[roomId];
  const s = W / 1920;
  const lines = [ROOM_NAMES[roomId], `Placeholder ${type === "pano" ? "360° pano" : "still"} · ${size.w} × ${size.h} sRGB JPG`, renderPathFor(line, roomId)];
  if (type === "pano") {
    paintPano(ctx, W, H, p, roomId === "terrace");
    // Captions on the side walls (±72°), at eye level where equirect barely bends.
    caption(ctx, W * 0.3, H * 0.47, s * 0.7, lines, "center");
    caption(ctx, W * 0.7, H * 0.47, s * 0.7, lines, "center");
  } else {
    paintStill(ctx, W, H, p);
    vignette(ctx, W, H);
    caption(ctx, W * 0.725, H * 0.33, s * 0.8, lines, "right");
  }
  dither(ctx, W, H);
  const tex = new THREE.CanvasTexture(canvas);
  tex.name = `placeholder_${line}_${roomId}`;
  return tex;
}
