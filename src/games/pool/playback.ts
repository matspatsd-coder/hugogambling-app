/* 8-Ball Pool Shot Playback & Quaternion Spin Integrator */

export interface BallSeg {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  wx: number;
  wy: number;
  wz: number;
  alx: number;
  aly: number;
  alz: number;
}

export interface DecodedShot {
  n: number;
  side: number;
  balls: (BallSeg[] | null)[];
  pots: { t: number; ball: number; pocket: number }[];
  potAt: Record<number, { t: number; ball: number; pocket: number }>;
  ev: { t: number; k: number; i: number; j: number; s: number }[];
  dur: number;
  pre: ([number, number] | null)[];
  noFrames: boolean;
  a: number;
  p: number;
  sx: number;
  sy: number;
}

export type Quat = [number, number, number, number];

const parseList = (v: any) => {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v.length) {
    try {
      const a = JSON.parse(v);
      return Array.isArray(a) ? a : null;
    } catch {
      return null;
    }
  }
  return null;
};

export const decodeShot = (last: any): DecodedShot | null => {
  if (!last || last.timeout || !Array.isArray(last.pre)) return null;
  const fr = parseList(last.fr);
  const balls: (BallSeg[] | null)[] = [];
  for (let i = 0; i < 16; i += 1) {
    const segs = fr ? fr[i] : null;
    if (!Array.isArray(segs) || !segs.length) {
      balls.push(null);
      continue;
    }
    balls.push(
      segs.map((s: number[]) => ({
        t: s[0] / 1e4,
        x: s[1] / 1e5,
        y: s[2] / 1e5,
        vx: s[3] / 1e4,
        vy: s[4] / 1e4,
        ax: s[5] / 1e4,
        ay: s[6] / 1e4,
        wx: s[7] / 100,
        wy: s[8] / 100,
        wz: s[9] / 100,
        alx: s[10] / 10,
        aly: s[11] / 10,
        alz: s[12] / 10,
      }))
    );
  }
  const pots = (last.pots || []).map((p: number[]) => ({ t: p[0] / 1e4, ball: p[1], pocket: p[2] }));
  const potAt: Record<number, { t: number; ball: number; pocket: number }> = {};
  pots.forEach((p: { t: number; ball: number; pocket: number }) => {
    potAt[p.ball] = p;
  });
  const ev = (parseList(last.ev) || [])
    .filter((e: any) => Array.isArray(e) && e.length >= 5)
    .map((e: number[]) => ({ t: e[0] / 1e4, k: e[1], i: e[2], j: e[3], s: e[4] / 100 }));
  const dur = fr ? (Number(last.dur) || 0) / 1000 : 0.25;
  return {
    n: last.n,
    side: last.side,
    balls,
    pots: fr ? pots : [],
    potAt: fr ? potAt : {},
    ev: fr ? ev : [],
    dur,
    pre: last.pre,
    noFrames: !fr,
    a: last.a,
    p: last.p,
    sx: last.sx,
    sy: last.sy,
  };
};

const segIndex = (segs: BallSeg[], t: number) => {
  let lo = 0;
  let hi = segs.length - 1;
  if (t <= segs[0].t) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
};

export const ballAt = (shot: DecodedShot, i: number, t: number) => {
  const segs = shot.balls[i];
  if (!segs) {
    const p = shot.pre[i];
    return p ? { x: p[0], y: p[1], vx: 0, vy: 0, wx: 0, wy: 0, wz: 0 } : null;
  }
  if (t < segs[0].t) {
    const p = shot.pre[i];
    if (p) return { x: p[0], y: p[1], vx: 0, vy: 0, wx: 0, wy: 0, wz: 0 };
  }
  const s = segs[segIndex(segs, t)];
  const dt = Math.max(0, t - s.t);
  let wz = s.wz + s.alz * dt;
  if ((s.wz > 0 && wz < 0) || (s.wz < 0 && wz > 0)) wz = 0;
  return {
    x: s.x + s.vx * dt + 0.5 * s.ax * dt * dt,
    y: s.y + s.vy * dt + 0.5 * s.ay * dt * dt,
    vx: s.vx + s.ax * dt,
    vy: s.vy + s.ay * dt,
    wx: s.wx + s.alx * dt,
    wy: s.wy + s.aly * dt,
    wz,
  };
};

export const qMul = (a: Quat, b: Quat): Quat => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];

export const qNorm = (q: Quat): Quat => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};

export const qRotate = (q: Quat, wx: number, wy: number, wz: number, dt: number): Quat => {
  const w = Math.hypot(wx, wy, wz);
  const angle = w * dt;
  if (angle < 1e-9) return q;
  const h = angle / 2;
  const s = Math.sin(h) / w;
  return qNorm(qMul([Math.cos(h), wx * s, wy * s, wz * s], q));
};

export const qInit = (seed: number): Quat => {
  let x = (seed * 2654435761) % 4294967296;
  const rnd = () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
  const tilt = (rnd() - 0.5) * 1.1;
  const tilt2 = (rnd() - 0.5) * 1.1;
  const spin = rnd() * Math.PI * 2;
  let q: Quat = [Math.cos(spin / 2), 0, 0, Math.sin(spin / 2)];
  q = qMul([Math.cos(tilt / 2), Math.sin(tilt / 2), 0, 0], q);
  q = qMul([Math.cos(tilt2 / 2), 0, Math.sin(tilt2 / 2), 0], q);
  return qNorm(q);
};

export const integrateSpin = (shot: DecodedShot, i: number, q: Quat, t0: number, t1: number): Quat => {
  if (!shot.balls[i] || t1 <= t0) return q;
  let t = t0;
  let out = q;
  let guard = 0;
  while (t < t1 - 1e-9 && guard < 300) {
    guard += 1;
    const b = ballAt(shot, i, t);
    if (!b) break;
    const w = Math.hypot(b.wx, b.wy, b.wz);
    const h = Math.min(t1 - t, w > 1e-6 ? Math.max(0.0005, 0.25 / w) : 0.05, 0.008);
    const m = ballAt(shot, i, t + h / 2);
    if (m) out = qRotate(out, m.wx, m.wy, m.wz, h);
    t += h;
  }
  return out;
};
