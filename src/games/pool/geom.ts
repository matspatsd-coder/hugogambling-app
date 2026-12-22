/* 8-Ball Pool Geometry, View Transform & Ghostball Raycast */

export const RAIL = 0.115;
export const CUSHION = 0.042;

export interface PoolSeg {
  px: number;
  py: number;
  qx: number;
  qy: number;
  dx: number;
  dy: number;
  len: number;
  nx: number;
  ny: number;
}

export interface PoolPocket {
  i: number;
  mx: number;
  my: number;
  ax: number;
  ay: number;
  hw: number;
  dc: number;
  hole?: [number, number, number];
}

export interface PoolGeo {
  L: number;
  W: number;
  R: number;
  headX: number;
  footX: number;
  vMin: number;
  vMax: number;
  powExp: number;
  tip: number;
  segs: PoolSeg[];
  pts: { x: number; y: number }[];
  pockets: PoolPocket[];
  afkLimit: number;
  maxShots: number;
}

export interface PoolView {
  s: number;
  ox: number;
  oy: number;
  portrait: boolean;
  toS: (x: number, y: number) => [number, number];
  toT: (X: number, Y: number) => [number, number];
  dirS: (dx: number, dy: number) => [number, number];
  cssW: number;
  cssH: number;
  outerW: number;
  outerH: number;
}

export const makeGeo = (g: any): PoolGeo | null => {
  if (!g || !Number.isFinite(g.L)) return null;
  const segs: PoolSeg[] = (g.segs || []).map((s: number[]) => {
    const [px, py, qx, qy, nx, ny] = s;
    const dx = qx - px;
    const dy = qy - py;
    const len = Math.hypot(dx, dy) || 1;
    return { px, py, qx, qy, dx: dx / len, dy: dy / len, len, nx: Number(nx) || 0, ny: Number(ny) || 0 };
  });
  const pockets: PoolPocket[] = (g.pockets || []).map((p: number[], i: number) => {
    const [mx, my, ax, ay, hw, dc] = p;
    return { i, mx, my, ax, ay, hw, dc };
  });
  return {
    L: g.L,
    W: g.W,
    R: g.R,
    headX: g.head_x,
    footX: g.foot_x,
    vMin: g.v_min,
    vMax: g.v_max,
    powExp: g.pow_exp,
    tip: g.tip,
    segs,
    pts: (g.pts || []).map(([x, y]: [number, number]) => ({ x, y })),
    pockets,
    afkLimit: g.afk_limit || 3,
    maxShots: g.max_shots || 200,
  };
};

export const makeView = (geo: PoolGeo, cssW: number, cssH: number, portrait: boolean): PoolView => {
  const outerW = (portrait ? geo.W : geo.L) + 2 * RAIL;
  const outerH = (portrait ? geo.L : geo.W) + 2 * RAIL;
  const s = Math.min(cssW / outerW, cssH / outerH);
  const ox = (cssW - outerW * s) / 2 + RAIL * s;
  const oy = (cssH - outerH * s) / 2 + RAIL * s;
  const { L, W } = geo;
  const toS: (x: number, y: number) => [number, number] = portrait
    ? (x, y) => [ox + y * s, oy + (L - x) * s]
    : (x, y) => [ox + x * s, oy + (W - y) * s];
  const toT: (X: number, Y: number) => [number, number] = portrait
    ? (X, Y) => [L - (Y - oy) / s, (X - ox) / s]
    : (X, Y) => [(X - ox) / s, W - (Y - oy) / s];
  const dirS: (dx: number, dy: number) => [number, number] = portrait
    ? (dx, dy) => [dy, -dx]
    : (dx, dy) => [dx, -dy];
  return { s, ox, oy, portrait, toS, toT, dirS, cssW, cssH, outerW: outerW * s, outerH: outerH * s };
};

export const toE4 = (a: number) => {
  let d = (a * 180) / Math.PI;
  d %= 360;
  if (d < 0) d += 360;
  return Math.round(d * 10000) % 3600000;
};

export const fromE4 = (e4: number) => ((Number(e4) || 0) / 10000) * (Math.PI / 180);

export const inCapture = (geo: PoolGeo, x: number, y: number) => {
  for (const p of geo.pockets) {
    const dep = p.ax * (x - p.mx) + p.ay * (y - p.my);
    if (dep >= p.dc && Math.abs(-p.ay * (x - p.mx) + p.ax * (y - p.my)) <= p.hw + 2 * geo.R) return p.i;
  }
  return -1;
};

export const placeOk = (
  geo: PoolGeo,
  balls: ([number, number] | null)[],
  x: number,
  y: number,
  kitchen: boolean,
  margin = 0
) => {
  const R = geo.R;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (x < R + margin || x > geo.L - R - margin || y < R + margin || y > geo.W - R - margin) return false;
  if (kitchen && x > geo.headX - margin) return false;
  if (inCapture(geo, x, y) >= 0) return false;
  for (const sg of geo.segs) {
    const u = (x - sg.px) * sg.dx + (y - sg.py) * sg.dy;
    if (u >= 0 && u <= sg.len && sg.nx * (x - sg.px) + sg.ny * (y - sg.py) < R + margin) return false;
  }
  for (const q of geo.pts) if (Math.hypot(x - q.x, y - q.y) < R + margin) return false;
  for (let i = 1; i < 16; i += 1) {
    const b = balls[i];
    if (b && Math.hypot(x - b[0], y - b[1]) < 2 * R + margin) return false;
  }
  return true;
};

export const nearestValid = (
  geo: PoolGeo,
  balls: ([number, number] | null)[],
  x: number,
  y: number,
  kitchen: boolean,
  fallback: [number, number] | null
): [number, number] | null => {
  const M = 0.0004;
  if (placeOk(geo, balls, x, y, kitchen, M)) return [x, y];
  const R = geo.R;
  let best: [number, number] | null = null;
  let bd = Infinity;
  for (let r = R * 0.25; r < 0.5 && !best; r += R * 0.25) {
    for (let k = 0; k < 24; k += 1) {
      const a = (k / 24) * Math.PI * 2;
      const px = x + r * Math.cos(a);
      const py = y + r * Math.sin(a);
      if (placeOk(geo, balls, px, py, kitchen, M)) {
        const d = Math.hypot(px - x, py - y);
        if (d < bd) {
          bd = d;
          best = [px, py];
        }
      }
    }
  }
  return best || fallback;
};

const rayCircle = (cx: number, cy: number, dx: number, dy: number, px: number, py: number, r: number) => {
  const fx = cx - px;
  const fy = cy - py;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const s1 = -b - sq;
  if (s1 > 1e-9) return s1;
  if (c <= 0 && b < 0) return 0;
  return null;
};

export interface AimTrace {
  kind: 'ball' | 'cushion' | 'pocket' | 'none';
  s: number;
  gx: number;
  gy: number;
  dx: number;
  dy: number;
  ball?: number;
  nx?: number;
  ny?: number;
  pocket?: number;
  n?: [number, number];
  t?: [number, number] | null;
  cut?: number;
}

export const traceAim = (
  geo: PoolGeo,
  balls: ([number, number] | null)[],
  cue: [number, number],
  a: number,
  ignore0 = true
): AimTrace => {
  const R = geo.R;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const [cx, cy] = cue;
  let best: any = { kind: 'none', s: 3.0 };
  for (let i = ignore0 ? 1 : 0; i < 16; i += 1) {
    const b = balls[i];
    if (!b) continue;
    const s = rayCircle(cx, cy, dx, dy, b[0], b[1], 2 * R);
    if (s !== null && s < best.s) best = { kind: 'ball', s, ball: i };
  }
  for (const sg of geo.segs) {
    const den = sg.nx * dx + sg.ny * dy;
    if (den >= -1e-9) continue;
    const s = (R - (sg.nx * (cx - sg.px) + sg.ny * (cy - sg.py))) / den;
    if (s < -1e-9 || s >= best.s) continue;
    const qx = cx + dx * s;
    const qy = cy + dy * s;
    const u = (qx - sg.px) * sg.dx + (qy - sg.py) * sg.dy;
    if (u >= 0 && u <= sg.len) best = { kind: 'cushion', s: Math.max(0, s), nx: sg.nx, ny: sg.ny };
  }
  for (const q of geo.pts) {
    const s = rayCircle(cx, cy, dx, dy, q.x, q.y, R);
    if (s !== null && s < best.s) {
      const gx = cx + dx * s;
      const gy = cy + dy * s;
      const l = Math.hypot(gx - q.x, gy - q.y) || 1;
      best = { kind: 'cushion', s, nx: (gx - q.x) / l, ny: (gy - q.y) / l };
    }
  }
  for (const p of geo.pockets) {
    const den = p.ax * dx + p.ay * dy;
    if (den <= 1e-9) continue;
    const s = (p.dc - (p.ax * (cx - p.mx) + p.ay * (cy - p.my))) / den;
    if (s < 0 || s >= best.s) continue;
    const qx = cx + dx * s;
    const qy = cy + dy * s;
    if (Math.abs(-p.ay * (qx - p.mx) + p.ax * (qy - p.my)) <= p.hw + 2 * R) best = { kind: 'pocket', s, pocket: p.i };
  }
  const gx = cx + dx * best.s;
  const gy = cy + dy * best.s;
  const out: AimTrace = { ...best, gx, gy, dx, dy };
  if (best.kind === 'ball' && best.ball !== undefined) {
    const b = balls[best.ball]!;
    const nx = b[0] - gx;
    const ny = b[1] - gy;
    const l = Math.hypot(nx, ny) || 1;
    out.n = [nx / l, ny / l];
    const dot = Math.max(-1, Math.min(1, dx * out.n[0] + dy * out.n[1]));
    out.cut = Math.acos(dot);
    const tx = dx - dot * out.n[0];
    const ty = dy - dot * out.n[1];
    const tl = Math.hypot(tx, ty);
    out.t = tl > 1e-6 ? [tx / tl, ty / tl] : null;
  }
  return out;
};

export const pocketAlong = (
  geo: PoolGeo,
  balls: ([number, number] | null)[],
  from: [number, number],
  dir: [number, number],
  skip: number
) => {
  const R = geo.R;
  let bestS = Infinity;
  let pocket = -1;
  for (const p of geo.pockets) {
    const den = p.ax * dir[0] + p.ay * dir[1];
    if (den <= 1e-9) continue;
    const s = (p.dc - (p.ax * (from[0] - p.mx) + p.ay * (from[1] - p.my))) / den;
    if (s < 0) continue;
    const qx = from[0] + dir[0] * s;
    const qy = from[1] + dir[1] * s;
    if (Math.abs(-p.ay * (qx - p.mx) + p.ax * (qy - p.my)) <= p.hw - R * 0.6 && s < bestS) {
      bestS = s;
      pocket = p.i;
    }
  }
  if (pocket < 0) return -1;
  for (let i = 0; i < 16; i += 1) {
    if (i === skip || !balls[i]) continue;
    const b = balls[i]!;
    const fx = b[0] - from[0];
    const fy = b[1] - from[1];
    const along = fx * dir[0] + fy * dir[1];
    if (along > 0 && along < bestS && Math.abs(fx * dir[1] - fy * dir[0]) < 2 * R) return -1;
  }
  return pocket;
};

export const groupOf = (b: number) => (b >= 1 && b <= 7 ? 'solids' : b >= 9 && b <= 15 ? 'stripes' : null);

export const legalFirst = (st: any, side: number, ball?: number | null) => {
  if (!st || ball === null || ball === undefined) return true;
  if (st.phase === 'break') return true;
  const gr = st.groups;
  if (!gr) return ball !== 8;
  const mine = gr[side];
  if (st.on8 && st.on8[side]) return ball === 8;
  return groupOf(ball) === mine;
};
