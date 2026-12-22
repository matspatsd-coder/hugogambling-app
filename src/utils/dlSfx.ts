// Procedural WebAudio Synthesizer Engine for RPS, 8-Ball Pool, Upgrader, Moles, Russian Roulette, UNO & Slide
// Synced with HugoGambling's master mute/volume settings in src/utils/sound.ts (0 extra audio files required!)
import { isSfxMuted, getMasterVolumePercent } from './sound';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let dry: GainNode | null = null;
let verbIn: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let rollNode: { src: AudioBufferSourceNode; lp: BiquadFilterNode; g: GainNode } | null = null;

const BASE_VOLUME = 0.48;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const vary = (x: number, pct = 0.04) => x * (1 + (Math.random() * 2 - 1) * pct);

function currentGain(): number {
  if (isSfxMuted()) return 0;
  return BASE_VOLUME * Math.max(0, Math.min(1, getMasterVolumePercent() / 100));
}

function buildImpulse(c: AudioContext, seconds = 1.5, decay = 3.2): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i += 1) {
      const t = i / len;
      lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.4 * t);
      d[i] = lp * Math.pow(1 - t, decay) * (i < c.sampleRate * 0.012 ? i / (c.sampleRate * 0.012) : 1);
    }
  }
  return ir;
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch {
      ctx = new AC();
    }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    master = ctx.createGain();
    master.gain.value = currentGain();
    master.connect(comp).connect(ctx.destination);
    dry = ctx.createGain();
    dry.gain.value = 1;
    dry.connect(master);
    const verb = ctx.createConvolver();
    verb.buffer = buildImpulse(ctx);
    const verbOut = ctx.createGain();
    verbOut.gain.value = 0.32;
    verbIn = ctx.createGain();
    verbIn.gain.value = 1;
    verbIn.connect(verb).connect(verbOut).connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
  }
  if (master && ctx) {
    master.gain.setTargetAtTime(currentGain(), ctx.currentTime, 0.015);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function unlockDlSfx(): void {
  const c = audio();
  if (!c) return;
  try {
    const s = c.createBufferSource();
    s.buffer = c.createBuffer(1, 1, c.sampleRate);
    s.connect(c.destination);
    s.start(0);
  } catch {
    // ignore
  }
}

if (typeof window !== 'undefined') {
  const onGesture = () => unlockDlSfx();
  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture, { passive: true });
}

function live(): AudioContext | null {
  const c = audio();
  if (!c || isSfxMuted() || currentGain() <= 0.001 || c.state !== 'running') return null;
  return c;
}

function out(c: AudioContext, node: AudioNode, { pan = 0, verb = 0 }: { pan?: number; verb?: number } = {}) {
  let n: AudioNode = node;
  if (pan && c.createStereoPanner) {
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    n.connect(p);
    n = p;
  }
  if (dry) n.connect(dry);
  if (verb > 0 && verbIn) {
    const s = c.createGain();
    s.gain.value = verb;
    n.connect(s).connect(verbIn);
  }
}

function env(g: GainNode, t: number, attack: number, dur: number, peak: number, release?: number) {
  const r = release ?? dur;
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + r);
}

function tone(o: {
  type?: OscillatorType;
  f0: number;
  f1?: number;
  dur?: number;
  peak?: number;
  at?: number;
  attack?: number;
  lp?: number | null;
  hp?: number | null;
  q?: number;
  pan?: number;
  verb?: number;
  detune?: number;
  curve?: 'exp' | 'lin';
}) {
  const c = live();
  if (!c) return;
  const {
    type = 'sine',
    f0,
    f1 = f0,
    dur = 0.1,
    peak = 0.2,
    at = 0,
    attack = 0.004,
    lp = null,
    hp = null,
    q = 0.7,
    pan = 0,
    verb = 0,
    detune = 0,
    curve = 'exp',
  } = o;
  const t = c.currentTime + Math.max(0, at);
  const osc = c.createOscillator();
  osc.type = type;
  osc.detune.value = detune;
  osc.frequency.setValueAtTime(Math.max(20, f0), t);
  if (f1 !== f0) {
    if (curve === 'lin') osc.frequency.linearRampToValueAtTime(Math.max(20, f1), t + dur);
    else osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  }
  const g = c.createGain();
  env(g, t, attack, dur, peak);
  let n: AudioNode = osc;
  if (lp) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    f.Q.value = q;
    n.connect(f);
    n = f;
  }
  if (hp) {
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    f.Q.value = q;
    n.connect(f);
    n = f;
  }
  n.connect(g);
  out(c, g, { pan, verb });
  osc.start(t);
  osc.stop(t + attack + dur + 0.08);
}

function hiss(o: {
  from?: number;
  to?: number;
  dur?: number;
  peak?: number;
  at?: number;
  attack?: number;
  type?: BiquadFilterType;
  q?: number;
  pan?: number;
  verb?: number;
  rate?: number;
}) {
  const c = live();
  if (!c || !noiseBuf) return;
  const {
    from = 2000,
    to = from,
    dur = 0.1,
    peak = 0.2,
    at = 0,
    attack = 0.004,
    type = 'bandpass',
    q = 1.1,
    pan = 0,
    verb = 0,
    rate = 1,
  } = o;
  const t = c.currentTime + Math.max(0, at);
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  s.playbackRate.value = rate;
  const f = c.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(Math.max(30, from), t);
  if (to !== from) f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
  const g = c.createGain();
  env(g, t, attack, dur, peak);
  s.connect(f).connect(g);
  out(c, g, { pan, verb });
  const off = Math.random() * Math.max(0, 1.45 - (attack + dur + 0.08));
  s.start(t, off);
  s.stop(t + attack + dur + 0.08);
}

function bell(o: {
  f: number;
  ratio?: number;
  index?: number;
  dur?: number;
  peak?: number;
  at?: number;
  pan?: number;
  verb?: number;
  type?: OscillatorType;
}) {
  const c = live();
  if (!c) return;
  const { f, ratio = 2.01, index = 1.2, dur = 0.6, peak = 0.12, at = 0, pan = 0, verb = 0.25, type = 'sine' } = o;
  const t = c.currentTime + Math.max(0, at);
  const car = c.createOscillator();
  const mod = c.createOscillator();
  const mg = c.createGain();
  car.type = type;
  car.frequency.value = f;
  mod.frequency.value = f * ratio;
  mg.gain.setValueAtTime(f * index, t);
  mg.gain.exponentialRampToValueAtTime(Math.max(1, f * index * 0.08), t + dur);
  mod.connect(mg).connect(car.frequency);
  const g = c.createGain();
  env(g, t, 0.003, dur, peak);
  car.connect(g);
  out(c, g, { pan, verb });
  car.start(t);
  mod.start(t);
  car.stop(t + dur + 0.1);
  mod.stop(t + dur + 0.1);
}

function metal(o: {
  base?: number;
  dur?: number;
  peak?: number;
  at?: number;
  pan?: number;
  verb?: number;
  partials?: number[];
}) {
  const { base = 600, dur = 0.25, peak = 0.08, at = 0, pan = 0, verb = 0.2, partials = [1, 2.76, 5.4, 8.93] } = o;
  partials.forEach((r, i) =>
    tone({
      type: 'sine',
      f0: vary(base * r, 0.01),
      dur: dur / (1 + i * 0.6),
      peak: peak / (1 + i * 0.7),
      at,
      attack: 0.002,
      pan,
      verb,
    })
  );
}

function poolRollSet(level: number) {
  const c = audio();
  if (!c || !noiseBuf || !dry) return;
  const lv = Math.max(0, Math.min(1, Number(level) || 0));
  if (!rollNode) {
    if (lv <= 0.002 || isSfxMuted()) return;
    try {
      const src = c.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 220;
      lp.Q.value = 0.7;
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 50;
      hp.Q.value = 0.7;
      const g = c.createGain();
      g.gain.value = 0.0001;
      src.connect(lp).connect(hp).connect(g);
      g.connect(dry);
      src.start();
      rollNode = { src, lp, g };
    } catch {
      rollNode = null;
      return;
    }
  }
  const t = c.currentTime;
  const target = isSfxMuted() || c.state !== 'running' ? 0.0001 : 0.0001 + 0.42 * lv;
  rollNode.g.gain.setTargetAtTime(target, t, 0.06);
  rollNode.lp.frequency.setTargetAtTime(160 + 340 * lv, t, 0.1);
}

function poolRollStop() {
  const n = rollNode;
  rollNode = null;
  if (!n || !ctx) return;
  try {
    n.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
  } catch {
    // ignore
  }
  setTimeout(() => {
    try {
      n.src.stop();
      n.src.disconnect();
      n.g.disconnect();
    } catch {
      // ignore
    }
  }, 450);
}

const poolAmp = (v: number) => Math.max(0, Math.min(1, Math.log1p(Math.max(0, v) * 2.2) / Math.log1p(24)));
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const note = (semi: number, base = 523.25) => base * Math.pow(2, semi / 12);

export const dlSfx = {
  // UI & Global
  hover: () => tone({ type: 'sine', f0: vary(2300, 0.06), dur: 0.018, peak: 0.018 }),
  click: () => {
    tone({ type: 'sine', f0: vary(920), f1: 560, dur: 0.035, peak: 0.12 });
    hiss({ from: 3200, dur: 0.012, peak: 0.05, type: 'highpass' });
  },
  select: () => {
    tone({ type: 'triangle', f0: vary(660), dur: 0.05, peak: 0.08 });
    tone({ type: 'triangle', f0: vary(990), dur: 0.07, peak: 0.07, at: 0.045 });
  },
  error: () => {
    tone({ type: 'sine', f0: 190, f1: 92, dur: 0.14, peak: 0.22 });
    hiss({ from: 500, dur: 0.08, peak: 0.06, type: 'lowpass' });
  },
  chip: () => {
    hiss({ from: vary(2400, 0.1), dur: 0.02, peak: 0.16, q: 3 });
    hiss({ from: vary(3300, 0.1), dur: 0.018, peak: 0.12, q: 3, at: 0.028 });
    tone({ type: 'sine', f0: vary(1850), dur: 0.05, peak: 0.04, at: 0.01 });
  },
  tick: (urgency = 0) => {
    const f = 1050 * (1 + urgency * 0.12);
    tone({ type: 'sine', f0: vary(f, 0.01), f1: f * 0.94, dur: 0.045, peak: 0.07 + urgency * 0.03 });
    hiss({ from: 2600 + urgency * 600, dur: 0.012, peak: 0.04, q: 2 });
  },
  timeUp: () => {
    tone({ type: 'square', f0: 330, dur: 0.12, peak: 0.05, lp: 1400 });
    tone({ type: 'square', f0: 247, dur: 0.18, peak: 0.05, lp: 1200, at: 0.12 });
  },
  win: (level = 0) => {
    const seq = level >= 2 ? [0, 4, 7, 12, 16, 19] : level === 1 ? [0, 4, 7, 12] : [0, 7, 12];
    const step = level >= 2 ? 0.075 : 0.085;
    seq.forEach((s, i) =>
      bell({
        f: note(s, 523.25),
        ratio: 3.01,
        index: 0.6,
        dur: 0.5 + i * 0.05,
        peak: 0.07,
        at: i * step,
        pan: i % 2 ? 0.25 : -0.25,
        verb: 0.35,
      })
    );
    hiss({ from: 5000, to: 9000, dur: 0.5, peak: 0.025, type: 'highpass', at: 0.05, verb: 0.3 });
    if (level >= 2) {
      tone({ type: 'sine', f0: 110, f1: 55, dur: 0.5, peak: 0.22, verb: 0.3 });
      dlSfx.coins(level === 3 ? 14 : 8, 0.25);
    }
  },
  lose: () => {
    tone({ type: 'triangle', f0: 392, dur: 0.14, peak: 0.07, lp: 1800 });
    tone({ type: 'triangle', f0: 294, f1: 262, dur: 0.3, peak: 0.07, lp: 1400, at: 0.13 });
  },
  coins: (n = 6, at0 = 0) => {
    for (let i = 0; i < n; i += 1) {
      const at = at0 + i * rnd(0.035, 0.085);
      metal({
        base: rnd(2600, 4400),
        dur: rnd(0.12, 0.22),
        peak: 0.035,
        at,
        pan: rnd(-0.5, 0.5),
        verb: 0.15,
        partials: [1, 1.41, 2.13],
      });
    }
  },

  // Cards & UNO
  cardFlip: () => {
    hiss({ from: 1200, to: 4200, dur: 0.06, peak: 0.12, q: 0.8 });
    tone({ type: 'sine', f0: vary(1500), dur: 0.02, peak: 0.05, at: 0.05 });
  },
  cardSlide: (pan = 0) => hiss({ from: vary(700), to: 2600, dur: vary(0.12, 0.1), peak: 0.09, q: 0.6, pan }),
  cardPlace: (pan = 0) => {
    hiss({ from: 1400, to: 600, dur: 0.05, peak: 0.2, type: 'lowpass', pan });
    tone({ type: 'sine', f0: vary(230), f1: 120, dur: 0.05, peak: 0.12, pan });
  },
  shuffle: () => {
    for (let i = 0; i < 9; i += 1) hiss({ from: rnd(1500, 3500), dur: 0.025, peak: 0.07, q: 1.5, at: i * rnd(0.04, 0.06) });
  },
  unoCall: () => {
    tone({ type: 'square', f0: 880, dur: 0.07, peak: 0.05, lp: 3000 });
    tone({ type: 'square', f0: 1320, dur: 0.12, peak: 0.05, lp: 3000, at: 0.08 });
  },
  skip: () => {
    hiss({ from: 2400, to: 700, dur: 0.16, peak: 0.12 });
    tone({ type: 'sine', f0: 600, f1: 300, dur: 0.18, peak: 0.08 });
  },
  penalty: (n = 2) => {
    for (let i = 0; i < n; i += 1) dlSfx.cardSlide(0.3);
    tone({ type: 'sawtooth', f0: 220, f1: 140, dur: 0.2, peak: 0.04, lp: 900 });
  },

  // Dice
  diceRoll: (dur = 1.0) => {
    let t = 0;
    let gap = 0.035;
    while (t < dur) {
      hiss({ from: rnd(1800, 3600), dur: 0.016, peak: rnd(0.05, 0.11), q: 2.2, at: t, pan: rnd(-0.4, 0.4) });
      if (Math.random() < 0.4) tone({ type: 'sine', f0: rnd(700, 1100), dur: 0.02, peak: 0.03, at: t });
      t += gap;
      gap *= 1.09;
    }
  },
  diceLand: () => {
    tone({ type: 'sine', f0: vary(520), f1: 300, dur: 0.06, peak: 0.16 });
    hiss({ from: 2200, dur: 0.02, peak: 0.08, q: 2 });
  },

  // Russian Roulette
  cylinder: (dur = 0.42) => {
    const n = 11;
    for (let i = 0; i < n; i += 1) {
      const p = i / (n - 1);
      const at = dur * (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
      hiss({ from: vary(5200, 0.08), dur: 0.006, peak: 0.11, type: 'highpass', at });
      tone({ type: 'square', f0: vary(3100, 0.05), dur: 0.008, peak: 0.02, at, lp: 6000 });
    }
  },
  cock: () => {
    metal({ base: 1900, dur: 0.05, peak: 0.07, partials: [1, 2.4] });
    hiss({ from: 4200, dur: 0.012, peak: 0.12, type: 'highpass' });
    metal({ base: 1250, dur: 0.07, peak: 0.08, at: 0.075, partials: [1, 2.1, 3.3] });
    hiss({ from: 2600, dur: 0.018, peak: 0.13, q: 2, at: 0.075 });
  },
  dryFire: () => {
    hiss({ from: 5600, dur: 0.008, peak: 0.28, type: 'highpass' });
    tone({ type: 'square', f0: vary(2300, 0.03), dur: 0.012, peak: 0.06, lp: 7000 });
    tone({ type: 'sine', f0: vary(4600, 0.02), dur: 0.09, peak: 0.012, at: 0.004 });
    tone({ type: 'sine', f0: 140, f1: 90, dur: 0.05, peak: 0.08 });
  },
  gunshot: () => {
    hiss({ from: 2400, dur: 0.018, peak: 1.0, type: 'highpass', q: 0.5 });
    hiss({ from: 3200, to: 700, dur: 0.28, peak: 0.75, type: 'lowpass', q: 0.4, verb: 0.9 });
    tone({ type: 'sine', f0: 92, f1: 38, dur: 0.32, peak: 0.95 });
    tone({ type: 'triangle', f0: 180, f1: 60, dur: 0.15, peak: 0.25, lp: 900 });
    hiss({ from: 900, to: 300, dur: 0.9, peak: 0.12, type: 'lowpass', at: 0.05, verb: 1 });
    tone({ type: 'sine', f0: 3650, dur: 1.4, peak: 0.016, at: 0.12, attack: 0.08 });
  },
  limbPop: () => {
    tone({ type: 'sine', f0: 330, f1: 70, dur: 0.14, peak: 0.42 });
    hiss({ from: 950, to: 380, dur: 0.1, peak: 0.25, q: 1.6 });
    tone({ type: 'sawtooth', f0: 210, f1: 120, dur: 0.12, peak: 0.06, lp: 420, at: 0.02 });
  },
  limbLand: (pan = 0) => {
    tone({ type: 'sine', f0: vary(180), f1: 80, dur: 0.07, peak: 0.16, pan });
    hiss({ from: 700, dur: 0.04, peak: 0.06, type: 'lowpass', pan });
  },
  bodyFall: () => {
    tone({ type: 'sine', f0: 120, f1: 46, dur: 0.24, peak: 0.5 });
    hiss({ from: 520, to: 160, dur: 0.2, peak: 0.16, type: 'lowpass', verb: 0.4 });
  },
  heartbeat: (strength = 1) => {
    tone({ type: 'sine', f0: 62, f1: 48, dur: 0.11, peak: 0.28 * strength, lp: 180 });
    tone({ type: 'sine', f0: 56, f1: 44, dur: 0.1, peak: 0.2 * strength, lp: 160, at: 0.17 });
  },
  pass: () => {
    hiss({ from: 500, to: 2300, dur: 0.24, peak: 0.12, q: 0.7 });
    tone({ type: 'triangle', f0: 520, f1: 780, dur: 0.12, peak: 0.04, at: 0.08 });
  },
  relief: () => hiss({ from: 900, to: 260, dur: 0.45, peak: 0.05, type: 'lowpass', at: 0.05 }),

  // RPS
  pump: (i = 0) => {
    hiss({ from: 900, to: 300, dur: 0.07, peak: 0.12, type: 'lowpass' });
    tone({ type: 'sine', f0: 160 + i * 30, f1: 90, dur: 0.07, peak: 0.3 });
  },
  reveal: () => {
    tone({ type: 'sine', f0: vary(480), f1: 920, dur: 0.05, peak: 0.16 });
    hiss({ from: 2600, dur: 0.03, peak: 0.12, q: 1.4 });
  },
  roundWin: () => {
    bell({ f: 1318.5, ratio: 3, index: 0.5, dur: 0.45, peak: 0.08, verb: 0.35 });
    bell({ f: 1975.5, ratio: 3, index: 0.4, dur: 0.5, peak: 0.06, at: 0.08, verb: 0.35 });
  },
  roundLose: () => tone({ type: 'triangle', f0: 260, f1: 180, dur: 0.18, peak: 0.1, lp: 1200 }),
  roundDraw: () => {
    tone({ type: 'triangle', f0: 520, dur: 0.07, peak: 0.07 });
    tone({ type: 'triangle', f0: 520, dur: 0.07, peak: 0.06, at: 0.09 });
  },

  // 8-Ball Pool
  poolCue: (power = 0.5, pan = 0) => {
    const p = Math.max(0, Math.min(1, power));
    tone({ type: 'triangle', f0: vary(1180 - p * 260), f1: 640, dur: 0.028, peak: 0.06 + p * 0.22, pan });
    hiss({ from: vary(3400), to: 1300, dur: 0.018 + p * 0.01, peak: 0.07 + p * 0.26, q: 0.9, pan });
    tone({ type: 'sine', f0: vary(210), f1: 110, dur: 0.05, peak: 0.04 + p * 0.2, pan });
  },
  poolClack: (v = 1, pan = 0) => {
    const a = poolAmp(v);
    if (a < 0.02) return;
    hiss({ from: vary(6200, 0.1), to: 2600, dur: 0.007 + a * 0.012, peak: 0.05 + a * 0.55, q: 0.9, pan, verb: 0.05 + a * 0.08 });
    tone({ type: 'sine', f0: vary(3150, 0.07), f1: 2550, dur: 0.028 + a * 0.035, peak: 0.02 + a * 0.24, pan, attack: 0.001 });
    tone({ type: 'sine', f0: vary(1720, 0.05), f1: 1450, dur: 0.018 + a * 0.02, peak: a * 0.1, pan, attack: 0.001 });
  },
  poolCushion: (v = 1, pan = 0) => {
    const a = poolAmp(v);
    if (a < 0.03) return;
    tone({ type: 'sine', f0: vary(150), f1: 78, dur: 0.06 + a * 0.05, peak: 0.04 + a * 0.42, pan });
    hiss({ from: vary(900), to: 260, dur: 0.05 + a * 0.04, peak: 0.02 + a * 0.18, type: 'lowpass', pan });
    hiss({ from: 2400, dur: 0.01, peak: a * 0.05, q: 1.2, pan });
  },
  poolPocket: (v = 1, pan = 0) => {
    const a = 0.35 + 0.65 * poolAmp(v);
    tone({ type: 'sine', f0: vary(230), f1: 105, dur: 0.07, peak: 0.12 + a * 0.22, pan });
    hiss({ from: 1600, to: 350, dur: 0.06, peak: 0.06 + a * 0.12, type: 'lowpass', pan });
    let t = 0.07;
    for (let i = 0; i < 4; i += 1) {
      t += vary(0.045 + i * 0.02, 0.2);
      tone({ type: 'sine', f0: vary(1250 - i * 140, 0.08), f1: 700, dur: 0.018, peak: (0.05 * a) / (i + 1), at: t, pan, attack: 0.001 });
      hiss({ from: 3200, dur: 0.008, peak: (0.04 * a) / (i + 1), q: 1.5, at: t, pan });
    }
    tone({ type: 'sine', f0: vary(96), f1: 58, dur: 0.12, peak: 0.12 + a * 0.12, at: t + 0.06, pan, verb: 0.15 });
  },
  poolPlace: () => {
    tone({ type: 'sine', f0: vary(420), f1: 230, dur: 0.04, peak: 0.09 });
    hiss({ from: 1400, dur: 0.02, peak: 0.04, type: 'lowpass' });
  },
  poolCall: () => {
    tone({ type: 'triangle', f0: vary(880), dur: 0.05, peak: 0.07 });
    tone({ type: 'triangle', f0: vary(1320), dur: 0.08, peak: 0.06, at: 0.05 });
  },
  poolFoul: () => {
    tone({ type: 'square', f0: 150, f1: 120, dur: 0.16, peak: 0.05, lp: 700 });
    tone({ type: 'square', f0: 110, f1: 92, dur: 0.22, peak: 0.05, lp: 600, at: 0.15 });
  },
  poolTurn: () => {
    bell({ f: 1046.5, ratio: 3, index: 0.35, dur: 0.35, peak: 0.05, verb: 0.3 });
    bell({ f: 1568, ratio: 3, index: 0.3, dur: 0.4, peak: 0.04, at: 0.09, verb: 0.3 });
  },
  poolNice: (n = 1) => {
    for (let i = 0; i < Math.min(4, n + 1); i += 1) {
      bell({ f: note(PENTA[2 + i * 2], 659.25), ratio: 2.01, index: 0.4, dur: 0.35, peak: 0.045, at: i * 0.07, verb: 0.35 });
    }
  },
  poolRoll: (level: number) => poolRollSet(level),
  poolRollStop: () => poolRollStop(),

  // Slide, Upgrader, Moles
  correct: (streak = 0) => {
    const s = PENTA[Math.min(PENTA.length - 1, streak)];
    bell({ f: note(s, 659.25), ratio: 2.01, index: 0.8, dur: 0.4, peak: 0.08, verb: 0.3 });
    bell({ f: note(s + 7, 659.25), ratio: 2.01, index: 0.6, dur: 0.4, peak: 0.05, at: 0.06, verb: 0.3 });
  },
  wrong: () => {
    tone({ type: 'sine', f0: 160, f1: 55, dur: 0.26, peak: 0.45 });
    hiss({ from: 1600, to: 400, dur: 0.12, peak: 0.12, type: 'lowpass' });
  },
  slideTick: (speed = 1) => {
    tone({ type: 'sine', f0: vary(1700 + speed * 400, 0.04), dur: 0.018, peak: 0.035 + Math.min(0.05, speed * 0.02) });
    hiss({ from: 4200, dur: 0.008, peak: 0.03, type: 'highpass' });
  },
  slideStop: () => {
    tone({ type: 'sine', f0: 240, f1: 110, dur: 0.1, peak: 0.3 });
    hiss({ from: 1600, dur: 0.03, peak: 0.12, type: 'lowpass' });
  },
  limboLand: (win = false) => {
    if (win) {
      bell({ f: 1046.5, ratio: 3.01, index: 0.7, dur: 0.42, peak: 0.08, verb: 0.3 });
      tone({ type: 'sine', f0: 320, f1: 560, dur: 0.08, peak: 0.12 });
    } else {
      tone({ type: 'sine', f0: 230, f1: 92, dur: 0.18, peak: 0.24 });
      hiss({ from: 1400, to: 300, dur: 0.1, peak: 0.08, type: 'lowpass' });
    }
  },
  wheelTick: (speed = 1) => {
    tone({ type: 'sine', f0: vary(1250 + speed * 320, 0.03), f1: 880, dur: 0.022, peak: 0.035 + Math.min(0.045, speed * 0.02) });
    hiss({ from: 3600, dur: 0.008, peak: 0.028, q: 2 });
  },
  wheelStop: () => {
    tone({ type: 'sine', f0: 330, f1: 140, dur: 0.12, peak: 0.26 });
    metal({ base: 760, dur: 0.32, peak: 0.045, verb: 0.3 });
  },
  upgrade: () => {
    [0, 4, 7, 12, 16].forEach((s, i) =>
      bell({ f: note(s, 659.25), ratio: 3.01, index: 0.5, dur: 0.45, peak: 0.07, at: i * 0.06, pan: i % 2 ? 0.2 : -0.2, verb: 0.35 })
    );
    hiss({ from: 2000, to: 9000, dur: 0.4, peak: 0.035, type: 'highpass' });
  },
  moleUp: (i = 0) => {
    const pan = (i - 3) / 4;
    tone({ type: 'sine', f0: vary(360 + i * 28), f1: 720, dur: 0.07, peak: 0.07, pan });
    hiss({ from: 600, to: 1500, dur: 0.06, peak: 0.05, pan, type: 'lowpass' });
  },
  moleDown: (i = 0) => tone({ type: 'sine', f0: vary(680), f1: 300, dur: 0.06, peak: 0.045, pan: (i - 3) / 4 }),
  whack: (pan = 0) => {
    tone({ type: 'sine', f0: 150, f1: 58, dur: 0.12, peak: 0.55, pan });
    hiss({ from: 2400, to: 500, dur: 0.06, peak: 0.3, pan });
    metal({ base: vary(540), dur: 0.16, peak: 0.035, pan });
  },
  thud: (pan = 0) => {
    tone({ type: 'sine', f0: 110, f1: 48, dur: 0.14, peak: 0.42, pan });
    hiss({ from: 620, to: 180, dur: 0.1, peak: 0.12, type: 'lowpass', pan });
  },
  giggle: () => {
    [0, 1, 2, 3].forEach((i) => tone({ type: 'triangle', f0: vary(920 - i * 55), f1: 720 - i * 55, dur: 0.05, peak: 0.045, at: i * 0.07 }));
  },
};

export default dlSfx;
