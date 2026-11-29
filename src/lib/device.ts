/**
 * Device capability probe, run once before the canvas exists (so the first frame already has the
 * right DPR and the right assets are requested). It opens a throwaway WebGL context, reads the
 * unmasked GPU string where the browser allows it, and releases the context immediately (iOS
 * caps live contexts per page).
 *
 *   HIGH    desktop with a discrete (or Apple-silicon-class) GPU
 *   MEDIUM  modern phone / laptop with integrated graphics, and every in-app browser
 *   LOW     software rendering, weak mobile GPUs, ≤ 3 GB RAM / ≤ 4 cores on phones, Save-Data
 *
 * PerformanceMonitor then adjusts at runtime (never above the detected tier), and the quality
 * toggle in the nav overrides both.
 */
import type { Quality } from "./quality";

export type InApp = "instagram" | "facebook" | "other" | null;

export interface DeviceProfile {
  webgl: boolean;
  webgl2: boolean;
  gpu: string;
  mobile: boolean;
  inApp: InApp;
  software: boolean;
  tier: Quality;
  reason: string;
}

/**
 * Phone layout: bottom sheets instead of side panels, only the selected room label. Narrow OR
 * short, so a landscape phone counts. Must match the `desk:` variant in globals.css.
 */
export const PHONE_MQ = "(max-width: 767px), (max-height: 500px)";

export function isPhoneLayout(): boolean {
  return typeof window !== "undefined" && window.matchMedia(PHONE_MQ).matches;
}

/** Touch-first or phone-sized. */
export function isMobileLike(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
}

/** Instagram / Facebook (and friends) wrap the page in their own WebView. */
export function inAppBrowser(ua = typeof navigator === "undefined" ? "" : navigator.userAgent): InApp {
  if (/Instagram/i.test(ua)) return "instagram";
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A|MessengerForiOS/i.test(ua)) return "facebook";
  if (/\b(Line|Snapchat|TikTok|musical_ly|BytedanceWebview|Twitter|LinkedInApp|Pinterest)\b/i.test(ua)) return "other";
  return null;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen|microsoft basic/i;
const DISCRETE = /nvidia|geforce|quadro|rtx|gtx|radeon\s*(rx|pro|r9|vii|hd 7|vega)|amd radeon(?!.*graphics)|arc a\d|apple m\d/i;
// Mobile GPUs that can't hold 60 fps with post + shadows: Adreno ≤ 5xx, Mali-4xx/T/G5x, PowerVR.
const WEAK_MOBILE = /adreno.{0,12}\b[1-5]\d\d\b|mali-(4\d\d|t\d+|g5\d)\b|powervr|sgx|videocore/i;

/**
 * iPhone / iPad (iPadOS reports itself as a Mac, but Macs have no touch points). Includes every
 * in-app browser on iOS: they are all WKWebView.
 */
export function isIOS(ua = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1;
}

/** iOS major version from the UA ("iPhone OS 18_1", "CPU OS 17_4"), or null. */
export function iosMajor(ua = typeof navigator === "undefined" ? "" : navigator.userAgent): number | null {
  const m = /(?:iPhone|CPU) OS (\d+)_/i.exec(ua);
  return m?.[1] ? Number(m[1]) : null;
}

let cached: DeviceProfile | null = null;

export function probeDevice(): DeviceProfile {
  if (cached) return cached;
  const mobile = isMobileLike();
  const inApp = inAppBrowser();
  let webgl = false;
  let webgl2 = false;
  let gpu = "";
  try {
    const canvas = document.createElement("canvas");
    const gl2 = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false });
    const gl = (gl2 ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    webgl = !!gl;
    webgl2 = !!gl2;
    if (gl) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      gl.getExtension("WEBGL_lose_context")?.loseContext(); // give the slot back right away
    }
  } catch {
    webgl = false;
  }

  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const memory = nav.deviceMemory ?? 8;
  const cores = nav.hardwareConcurrency ?? 8;
  const saveData = !!nav.connection?.saveData;
  const software = SOFTWARE.test(gpu);
  // iOS tells us nothing through cores / memory / GPU: WebKit clamps hardwareConcurrency (≤ 4, to
  // resist fingerprinting), has no deviceMemory, and masks the GPU as "Apple GPU". Judged on those,
  // every iPhone would land on LOW. The signals that do mean "old iPhone": no WebGL2 (iOS ≤ 14)
  // and iOS ≤ 15 (the last release for iPhone 7 and older). PerformanceMonitor covers the rest.
  const ios = isIOS();
  const iosVer = ios ? iosMajor() : null;
  const weakMobile = ios ? !webgl2 || (iosVer !== null && iosVer <= 15) : WEAK_MOBILE.test(gpu) || memory <= 3 || cores <= 4;

  let tier: Quality;
  let reason: string;
  if (!webgl) [tier, reason] = ["low", "no WebGL"];
  else if (software) [tier, reason] = ["low", "software renderer"];
  else if (saveData) [tier, reason] = ["low", "Save-Data"];
  else if (mobile && weakMobile) [tier, reason] = ["low", ios ? "old iOS device" : "weak mobile device"];
  else if (mobile) [tier, reason] = ["medium", "mobile"];
  else if (DISCRETE.test(gpu) || (/apple gpu/i.test(gpu) && cores >= 8)) [tier, reason] = ["high", "desktop, discrete-class GPU"];
  else [tier, reason] = ["medium", "integrated graphics"];
  // In-app WebViews share memory with the host app and get killed first: never start above medium.
  if (inApp && tier === "high") [tier, reason] = ["medium", `${inApp} in-app browser`];

  cached = { webgl, webgl2, gpu, mobile, inApp, software, tier, reason };
  return cached;
}

/**
 * matchMedia change listener that also works on the older WebKit builds some in-app browsers
 * still ship (no MediaQueryList.addEventListener before iOS 14). Returns the cleanup.
 */
export function onMediaChange(mq: MediaQueryList, fn: () => void): () => void {
  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }
  const legacy = mq as MediaQueryList & { addListener(f: () => void): void; removeListener(f: () => void): void };
  legacy.addListener(fn);
  return () => legacy.removeListener(fn);
}

/** Device pixel ratio, never above the screen's real one (supersampling is pure cost). */
export function deviceDpr(): number {
  return typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
}
