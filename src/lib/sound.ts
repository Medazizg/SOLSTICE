/**
 * Sound: muted by default, Web Audio only, and every sound is synthesised, so it ships 0 KB of
 * audio files (the brief's ceiling is 400 KB).
 *
 *   pad    a soft, low A-major-9 chord: detuned sines through a slow-breathing low-pass, ~-28 dBFS
 *   click  unit selection: a short, damped sine blip with a breath of noise
 *   woosh  room entry: band-passed noise swept up and back down over 1.2 s
 *
 * The AudioContext is created only inside a user gesture (the toggle itself, or the first
 * pointer/key press after a stored "on" preference), as browsers require. It suspends whenever the
 * tab is hidden or sound is off, so it costs nothing when silent.
 */

const STORE_KEY = "solstice:sound";
const PAD_LEVEL = 0.045;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let padGain: GainNode | null = null;
let noise: AudioBuffer | null = null;
let enabled = false;
const listeners = new Set<(on: boolean) => void>();

function readPref(): boolean {
  try {
    return localStorage.getItem(STORE_KEY) === "on";
  } catch {
    return false;
  }
}
function writePref(on: boolean): void {
  try {
    localStorage.setItem(STORE_KEY, on ? "on" : "off");
  } catch {
    /* private mode: the toggle still works for this visit */
  }
}

/** Build the graph. Must run inside a user gesture. */
function ensureContext(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0;
  // Gentle bus compression keeps the click and woosh from ever spiking.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -24;
  comp.ratio.value = 3;
  master.connect(comp).connect(ctx.destination);

  // 2 s of white noise, shared by the click and the woosh.
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const ch = noise.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;

  buildPad(ctx, master);
  return ctx;
}

function buildPad(ac: AudioContext, out: AudioNode): void {
  padGain = ac.createGain();
  padGain.gain.value = 0;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 520;
  lp.Q.value = 0.4;
  // The filter breathes over ~14 s; the level drifts over ~19 s.
  const lfo = ac.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoDepth = ac.createGain();
  lfoDepth.gain.value = 180;
  lfo.connect(lfoDepth).connect(lp.frequency);
  const swell = ac.createOscillator();
  swell.frequency.value = 0.052;
  const swellDepth = ac.createGain();
  swellDepth.gain.value = 0.25;
  const body = ac.createGain();
  body.gain.value = 0.75;
  swell.connect(swellDepth).connect(body.gain);
  // A2 · E3 · C#4 · B3 (A major 9 voicing), each a pair of slightly detuned sines.
  for (const [f, level] of [
    [110, 0.5],
    [164.81, 0.32],
    [277.18, 0.16],
    [246.94, 0.12],
  ] as const) {
    for (const detune of [-6, 6]) {
      const o = ac.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      o.detune.value = detune;
      const g = ac.createGain();
      g.gain.value = level / 2;
      o.connect(g).connect(lp);
      o.start();
    }
  }
  lp.connect(body).connect(padGain).connect(out);
  lfo.start();
  swell.start();
}

function ramp(param: AudioParam, to: number, seconds: number): void {
  if (!ctx) return;
  const now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(to, now + seconds);
}

function apply(on: boolean): void {
  if (!ctx || !master || !padGain) return;
  if (on) {
    void ctx.resume();
    ramp(master.gain, 1, 0.4);
    ramp(padGain.gain, PAD_LEVEL, 3.5); // the pad swells in slowly
  } else {
    ramp(master.gain, 0, 0.8);
    const c = ctx;
    window.setTimeout(() => {
      if (!enabled && c.state === "running") void c.suspend();
    }, 900);
  }
}

export function isSoundOn(): boolean {
  return enabled;
}

export function onSoundChange(fn: (on: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Call from a user gesture (the toggle's click handler). */
export function setSound(on: boolean): void {
  enabled = on;
  writePref(on);
  if (on && !ensureContext()) {
    enabled = false;
  }
  apply(enabled);
  for (const fn of listeners) fn(enabled);
}

/**
 * Restore a stored "on" preference. Audio can't start before a gesture, so this waits for the
 * first pointer or key press. Returns the cleanup.
 */
export function initSound(): () => void {
  const arm = () => {
    cleanup();
    if (!enabled) setSound(true);
  };
  const cleanup = () => {
    window.removeEventListener("pointerdown", arm);
    window.removeEventListener("keydown", arm);
  };
  if (readPref()) {
    window.addEventListener("pointerdown", arm, { once: true });
    window.addEventListener("keydown", arm, { once: true });
  }
  const vis = () => {
    if (!ctx) return;
    if (document.hidden) void ctx.suspend();
    else if (enabled) void ctx.resume();
  };
  document.addEventListener("visibilitychange", vis);
  return () => {
    cleanup();
    document.removeEventListener("visibilitychange", vis);
  };
}

/** Unit selection: a soft, short tick. */
export function playClick(): void {
  if (!enabled || !ctx || !master || !noise) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(1320, t);
  o.frequency.exponentialRampToValueAtTime(660, t + 0.06);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.07, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.14);
  // A breath of high noise gives it a tactile edge.
  const n = ctx.createBufferSource();
  n.buffer = noise;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 4000;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.025, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  n.connect(hp).connect(ng).connect(master);
  n.start(t, Math.random());
  n.stop(t + 0.04);
}

/** Room entry: an airy band-passed sweep, timed to the 1.4 s flight. */
export function playWoosh(): void {
  if (!enabled || !ctx || !master || !noise) return;
  const t = ctx.currentTime;
  const n = ctx.createBufferSource();
  n.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 1.1;
  bp.frequency.setValueAtTime(260, t);
  bp.frequency.exponentialRampToValueAtTime(1900, t + 0.75);
  bp.frequency.exponentialRampToValueAtTime(420, t + 1.3);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.11, t + 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
  n.connect(bp).connect(g).connect(master);
  n.start(t, Math.random() * 0.5);
  n.stop(t + 1.4);
}
