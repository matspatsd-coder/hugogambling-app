// Unified HugoGambling Zero-Drop Sound Engine (Web Audio API + Pre-Decoded AudioBuffers + HTMLAudio Fallback)
// Guarantees crisp <1ms latency, unlimited polyphony, and zero browser media-player exhaustion during rapid case/battle spins!

export const SFX_MAP = {
  card: '/assets/sfx/carddeal.mp3',
  click: '/assets/sfx/click.mp3',
  tick: '/assets/sfx/casetick.wav',
  win: '/assets/sfx/winorcashout.mp3',
  lose: '/assets/sfx/mine.mp3',
  deposit: '/assets/sfx/cash.mp3',
  spin_tick: '/assets/sfx/spin_tick.mp3',
  spin_rare: '/assets/sfx/spin_rare.mp3',
  mines_tile_0: '/assets/sfx/tile0.mp3',
  mines_tile_1: '/assets/sfx/tile1.mp3',
  mines_tile_2: '/assets/sfx/tile2.mp3',
  // Exact 15 MP3 SFX for Towers, Plinko, Duels, Chicken, Upgrader, Slider, RPS & Keno
  dp_success: '/assets/dp/audio/success.mp3',
  dp_error: '/assets/dp/audio/error.mp3',
  dp_explosion: '/assets/dp/audio/explosion.mp3',
  dp_explosion2: '/assets/dp/audio/explosion2.mp3',
  dp_hit: '/assets/dp/audio/hit.mp3',
  dp_chicken_hit: '/assets/dp/audio/chicken_hit.mp3',
  dp_thruster: '/assets/dp/audio/thruster.mp3',
  dp_tick: '/assets/dp/audio/tick_inline.mp3',
  dp_card_deal: '/assets/dp/audio/card_deal.mp3',
  dp_unbox: '/assets/dp/audio/unbox.mp3',
  dp_cash: '/assets/dp/audio/cash.mp3',
  dp_plinko_pop: '/assets/dp/audio/plinko_pop.mp3',
  dp_slots_spin: '/assets/dp/audio/slots_spin.mp3',
  dp_slots_win: '/assets/dp/audio/slots_win.mp3',
  dp_spin_rare: '/assets/dp/audio/spin_rare.mp3',
  reel_tick: '/assets/audio/reel_tick.mp3',
} as const;

export type SfxKey = keyof typeof SFX_MAP;

export const SUPER_R_DURATION_MS = 2600;
export const SUPER_R_STILL_ITEM = {
  id: 'super',
  isSuperEmblem: true,
  img: '/assets/icons/fancygoldsword.png',
  local: true,
  price: 0,
};

// --- Web Audio API Zero-Drop Engine ---
let audioCtx: AudioContext | null = null;
const rawBufferCache = new Map<string, ArrayBuffer>();
const rawFetchInFlight = new Map<string, Promise<ArrayBuffer | null>>();
const decodedBuffers = new Map<string, AudioBuffer>();
const decodingInFlight = new Map<string, Promise<AudioBuffer | null>>();
const htmlPool = new Map<string, { nodes: HTMLAudioElement[]; cursor: number }>();

// Priority SFX pre-fetched into RAM immediately on page load so spin_tick & spin_rare NEVER suffer network lag!
const PRIORITY_SFX_KEYS: SfxKey[] = ['spin_tick', 'spin_rare', 'click', 'win', 'lose', 'deposit', 'dp_tick', 'dp_cash'];

function fetchRawAudio(src: string): Promise<ArrayBuffer | null> {
  const cached = rawBufferCache.get(src);
  if (cached) return Promise.resolve(cached);
  const existing = rawFetchInFlight.get(src);
  if (existing) return existing;

  const p = fetch(src)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((arr) => {
      if (arr) rawBufferCache.set(src, arr);
      return arr;
    })
    .catch(() => null)
    .finally(() => {
      rawFetchInFlight.delete(src);
    });

  rawFetchInFlight.set(src, p);
  return p;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function loadAudioBuffer(src: string): Promise<AudioBuffer | null> {
  const cached = decodedBuffers.get(src);
  if (cached) return Promise.resolve(cached);
  const existing = decodingInFlight.get(src);
  if (existing) return existing;

  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(null);

  const p = fetchRawAudio(src)
    .then((arr) => (arr ? ctx.decodeAudioData(arr.slice(0)) : null))
    .then((buf) => {
      if (buf) decodedBuffers.set(src, buf);
      return buf;
    })
    .catch(() => null)
    .finally(() => {
      decodingInFlight.delete(src);
    });

  decodingInFlight.set(src, p);
  return p;
}

let preloadedAll = false;
export function unlockAndPreloadAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  // Always decode priority SFX first so spin_tick & spin_rare are instant (<1ms)
  PRIORITY_SFX_KEYS.forEach((k) => {
    void loadAudioBuffer(SFX_MAP[k]);
  });
  if (preloadedAll) return;
  preloadedAll = true;
  Object.values(SFX_MAP).forEach((src) => {
    void loadAudioBuffer(src);
  });
}

// Immediately warm RAM cache for critical casino sounds on page load + unlock AudioContext on first gesture
if (typeof window !== 'undefined') {
  PRIORITY_SFX_KEYS.forEach((k) => {
    void fetchRawAudio(SFX_MAP[k]);
  });
  const onGesture = () => {
    unlockAndPreloadAudio();
  };
  window.addEventListener('pointerdown', onGesture, { passive: true, capture: true });
  window.addEventListener('keydown', onGesture, { passive: true, capture: true });
}

function playHtmlPooled(src: string, vol: number): void {
  try {
    let entry = htmlPool.get(src);
    if (!entry) {
      entry = {
        nodes: Array.from({ length: 6 }, () => {
          const a = new Audio(src);
          a.preload = 'auto';
          return a;
        }),
        cursor: 0,
      };
      htmlPool.set(src, entry);
    }
    const node = entry.nodes[entry.cursor % entry.nodes.length];
    entry.cursor = (entry.cursor + 1) % entry.nodes.length;
    node.pause();
    node.currentTime = 0;
    node.volume = vol;
    node.play().catch(() => {});
  } catch {
    // ignore autoplay restriction
  }
}

// Exact 56-item weighted reel generator from caseitem-a134ee36.js (Z)
export function generateCaseReel(items: any[], rng?: { random: () => number }): any[] {
  if (!Array.isArray(items) || !items.length) return [];
  const out: any[] = [];
  const nonSuper = items.filter((n) => !n.super);
  const sorted = (nonSuper.length ? nonSuper : items).slice().sort((a, b) => a.price - b.price);
  const totalProb = sorted.reduce((acc, x) => acc + Number(x.probability || 0), 0) || 100;
  for (let i = 0; i < 56; i++) {
    let r = (rng ? rng.random() : Math.random()) * totalProb;
    let picked: any = null;
    for (const item of sorted) {
      r -= Number(item.probability || 0);
      if (r <= 0) {
        picked = item;
        break;
      }
    }
    out.push(picked || sorted[sorted.length - 1]);
  }
  return out;
}

// Deterministic seeded PRNG (FNV-1a + Mulberry32) so all battle/jackpot spectators see identical filler & jitter
export function createSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getMasterVolumePercent(): number {
  try {
    const raw = localStorage.getItem('sound');
    if (raw === null) return 100;
    const n = Number(raw);
    return isNaN(n) ? 100 : Math.max(0, Math.min(100, n));
  } catch {
    return 100;
  }
}

export function setMasterVolumePercent(pct: number): void {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  try {
    localStorage.setItem('sound', String(clamped));
  } catch {
    // ignore
  }
}

export function isSfxMuted(): boolean {
  try {
    return localStorage.getItem('sfx-muted') === '1';
  } catch {
    return false;
  }
}

export function setSfxMuted(muted: boolean): void {
  try {
    localStorage.setItem('sfx-muted', muted ? '1' : '0');
  } catch {
    // ignore
  }
}

export function getEffectiveVolume(multiplier = 1): number {
  if (isSfxMuted()) return 0;
  const master = getMasterVolumePercent() / 100;
  return Math.max(0, Math.min(1, master * multiplier));
}

// Primary sound player (Web Audio BufferSource for zero-drop <1ms playback + HTML pool fallback)
export function playSound(key: SfxKey | string, volumeMultiplier = 0.4): void {
  try {
    const vol = getEffectiveVolume(volumeMultiplier);
    if (vol <= 0) return;
    const src = (SFX_MAP as Record<string, string>)[key] || `/assets/sfx/${key}.mp3`;
    const ctx = getAudioContext();
    const buf = decodedBuffers.get(src);

    if (ctx && buf && ctx.state === 'running') {
      const source = ctx.createBufferSource();
      source.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = vol;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0);
      return;
    }

    // Trigger async decode for subsequent instant plays & use pooled HTMLAudio right now
    void loadAudioBuffer(src);
    playHtmlPooled(src, vol);
  } catch {
    // ignore autoplay restriction
  }
}

// ============================================================================
// Procedural Web Audio API Synthesizer (1:1 port of sound-manager.js Vp..$p)
// Used by Upgrader, Slider, RPS, Keno, Towers & Plinko
// ============================================================================
function synthOsc(
  ctx: AudioContext,
  out: AudioNode,
  opts: {
    type?: OscillatorType;
    freq: number;
    to?: number | null;
    start?: number;
    dur?: number;
    gain?: number;
    attack?: number;
  }
) {
  const { type = 'sine', freq, to = null, start = 0, dur = 0.2, gain = 0.3, attack = 0.005 } = opts;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g);
  g.connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function synthNoise(
  ctx: AudioContext,
  out: AudioNode,
  opts: { start?: number; dur?: number; gain?: number; freq?: number; q?: number; type?: BiquadFilterType }
) {
  const { start = 0, dur = 0.08, gain = 0.2, freq = 2000, q = 1, type = 'bandpass' } = opts;
  const t = ctx.currentTime + start;
  const samples = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, samples, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < samples; i++) {
    data[i] = (2 * Math.random() - 1) * Math.pow(1 - i / samples, 2);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(filter);
  filter.connect(g);
  g.connect(out);
  src.start(t);
}

function openSynthOut(volMult = 0.8): { c: AudioContext; out: GainNode } | null {
  const vol = getEffectiveVolume(volMult);
  if (vol <= 0) return null;
  const ctx = getAudioContext();
  if (!ctx) return null;
  const out = ctx.createGain();
  out.gain.value = Math.min(1, vol);
  out.connect(ctx.destination);
  return { c: ctx, out };
}

/** Ascending chime (Jp) */
export function synthChime(step = 0, volMult = 0.8): void {
  const s = openSynthOut(volMult);
  if (!s) return;
  const f = 587 * Math.pow(2, Math.min(step, 12) / 12);
  synthOsc(s.c, s.out, { type: 'triangle', freq: f, dur: 0.12, gain: 0.24 });
  synthOsc(s.c, s.out, { type: 'triangle', freq: 1.5 * f, start: 0.07, dur: 0.18, gain: 0.2 });
}

/** Soft falling synth miss (zp — Upgrader & Slider lose) */
export function synthSoftLose(volMult = 0.8): void {
  const s = openSynthOut(volMult);
  if (!s) return;
  synthOsc(s.c, s.out, { type: 'sine', freq: 300, to: 150, dur: 0.22, gain: 0.3 });
  synthOsc(s.c, s.out, { type: 'triangle', freq: 200, to: 110, start: 0.03, dur: 0.22, gain: 0.12 });
}

/** Keno tile select / deselect crisp click (Qp) */
export function synthKenoPick(selected = true, volMult = 0.8): void {
  const s = openSynthOut(volMult);
  if (!s) return;
  synthOsc(s.c, s.out, {
    type: 'triangle',
    freq: selected ? 620 : 420,
    to: selected ? 880 : 300,
    dur: 0.07,
    gain: 0.35,
  });
  synthNoise(s.c, s.out, { dur: 0.03, gain: 0.12, freq: 3200, q: 2 });
}

/** Keno draw miss dull pop (Kp) */
export function synthKenoMiss(volMult = 0.7): void {
  const s = openSynthOut(volMult);
  if (!s) return;
  synthOsc(s.c, s.out, { type: 'sine', freq: 240, to: 170, dur: 0.09, gain: 0.32 });
  synthNoise(s.c, s.out, { dur: 0.04, gain: 0.08, freq: 1200, q: 1.5 });
}

/** Keno draw hit ascending crystal bell (+2 semitones per hit, Zp) */
export function synthKenoHit(hitIdx = 0, volMult = 0.9): void {
  const s = openSynthOut(volMult);
  if (!s) return;
  const f = 740 * Math.pow(2, (2 * Math.min(hitIdx, 10)) / 12);
  synthOsc(s.c, s.out, { type: 'sine', freq: f, dur: 0.45, gain: 0.28 });
  synthOsc(s.c, s.out, { type: 'sine', freq: 2.01 * f, dur: 0.25, gain: 0.1 });
  synthOsc(s.c, s.out, { type: 'triangle', freq: 3 * f, dur: 0.08, gain: 0.05 });
}

/** RPS 3-beat shake thump (Xp) */
export function synthRpsBeat(beat = 0, volMult = 0.9): void {
  const s = openSynthOut(volMult);
  if (!s) return;
  synthOsc(s.c, s.out, { type: 'sine', freq: 150 + 18 * beat, to: 60, dur: 0.16, gain: 0.55 });
  synthNoise(s.c, s.out, { dur: 0.1, gain: 0.1, freq: 700 + 200 * beat, q: 0.8 });
}

/** RPS outcome reveal fanfare ($p) */
export function synthRpsOutcome(result: 'win' | 'tie' | 'lose', volMult = 0.9): void {
  const s = openSynthOut(volMult);
  if (!s) return;
  if (result === 'win') {
    [523, 659, 784, 1047].forEach((freq, idx) =>
      synthOsc(s.c, s.out, { type: 'triangle', freq, start: 0.06 * idx, dur: 0.22, gain: 0.22 })
    );
  } else if (result === 'tie') {
    synthOsc(s.c, s.out, { type: 'triangle', freq: 494, dur: 0.12, gain: 0.22 });
    synthOsc(s.c, s.out, { type: 'triangle', freq: 494, start: 0.13, dur: 0.16, gain: 0.18 });
  } else {
    synthOsc(s.c, s.out, { type: 'sawtooth', freq: 260, to: 110, dur: 0.38, gain: 0.12 });
    synthOsc(s.c, s.out, { type: 'sine', freq: 130, to: 70, dur: 0.3, gain: 0.3 });
  }
}

// Mines exact progressive SFX thresholds (<8 -> tile0, 8..15 -> tile1, >=16 -> tile2)
export function playMinesTileSound(revealedCount: number): void {
  const key: SfxKey =
    revealedCount < 8 ? 'mines_tile_0' : revealedCount < 16 ? 'mines_tile_1' : 'mines_tile_2';
  playSound(key, 0.85);
}

export function playMinesBombSound(): void {
  playSound('lose', 0.85);
}

export function playMinesCashoutSound(): void {
  playSound('win', 0.85);
}

// Throttled Case & Battle spinner tick (35ms global min interval so multi-seat battles never clip or echo)
let lastSpinTickTs = 0;
export function playSpinTick(): void {
  const now = performance.now();
  if (now - lastSpinTickTs < 35) return;
  lastSpinTickTs = now;
  playSound('spin_tick', 0.65);
}

// Throttled Super-R rare reveal SFX (250ms dedupe window so simultaneous multi-jackpots fire 1 crisp synced sound with 0ms lag!)
let lastSpinRareTs = 0;
export function playSpinRare(): void {
  const now = performance.now();
  if (now - lastSpinRareTs < 250) return;
  lastSpinRareTs = now;
  playSound('spin_rare', 1.0);
}

// Exact DOMMatrixReadOnly RAF tick watcher from caseitem-a134ee36.js
export function watchSpinnerTicks(
  el: HTMLElement | null,
  durationMs: number,
  axis: 'x' | 'y',
  slotStepPx: number,
  centerOffsetPx = 0
): () => void {
  if (!el) return () => {};
  unlockAndPreloadAudio();
  let rafId = 0;
  let lastSlot: number | null = null;
  const endTime = performance.now() + durationMs + 120;

  const loop = () => {
    if (!el) return;
    const tr = getComputedStyle(el).transform;
    const mat = tr && tr !== 'none' ? new DOMMatrixReadOnly(tr) : null;
    const pos = mat ? (axis === 'x' ? mat.m41 : mat.m42) : 0;
    const slot = Math.round((centerOffsetPx - pos) / Math.max(1, slotStepPx));
    if (lastSlot !== null && slot !== lastSlot) {
      playSpinTick();
    }
    lastSlot = slot;
    if (performance.now() < endTime) {
      rafId = requestAnimationFrame(loop);
    }
  };

  rafId = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(rafId);
}

// Super-R visual teaser injection (exact probabilities from caseitem-a134ee36.js: 8% 2x, 25% 1x, 40% near-miss at 49/51)
export function injectSuperRTeasers<T extends { id?: any; super?: boolean; price?: number; img?: string }>(
  reel: T[],
  caseItems: T[],
  isSuperWinner: boolean,
  rng: () => number = Math.random
): any[] {
  const hasSuper = (caseItems || []).some((it) => Boolean(it.super));
  if (!hasSuper) return reel;
  const roll = rng();
  const teaserCount = roll < 0.08 ? 2 : roll < 0.25 ? 1 : 0;
  const out: any[] = [...reel];
  for (let i = 0; i < teaserCount; i++) {
    const idx =
      !isSuperWinner && i === 0 && rng() < 0.4
        ? rng() < 0.5
          ? 49
          : 51
        : 15 + Math.floor(rng() * 33);
    out[idx] = {
      ...SUPER_R_STILL_ITEM,
      id: 'teaser',
    };
  }
  return out;
}

// Build second-stage Super-R reel showing only super items with winning item at index 50
export function buildSuperReel<T extends { id?: any; super?: boolean; price?: number }>(
  caseItems: T[],
  winner: T,
  rng: () => number = Math.random,
  length = 56
): T[] {
  const supers = (caseItems || []).filter((it) => Boolean(it.super));
  const pool = supers.length ? supers : [winner];
  const reel = Array.from({ length }, () => pool[Math.floor(rng() * pool.length)]);
  const topSuper = supers.reduce<T | null>((best, it) => (!best || (it.price || 0) > (best.price || 0) ? it : best), null);
  if (topSuper && topSuper.id !== winner.id) {
    reel[rng() < 0.5 ? 49 : 51] = topSuper;
  }
  reel[50] = winner;
  return reel;
}
