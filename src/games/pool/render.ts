/* 8-Ball Pool Canvas 2D Table + 3D Quaternion Pixel-Shaded Ball Renderer */
import { RAIL, CUSHION, PoolGeo, PoolView } from './geom';
import { Quat } from './playback';

export const BALL_COLORS: Record<number, [number, number, number]> = {
  0: [246, 243, 234],
  1: [247, 190, 32],
  2: [27, 78, 214],
  3: [214, 40, 40],
  4: [94, 40, 145],
  5: [242, 112, 26],
  6: [20, 134, 72],
  7: [128, 26, 30],
  8: [18, 18, 20],
};

export const ballRGB = (i: number): [number, number, number] => BALL_COLORS[i <= 8 ? i : i - 8];
export const ballCss = (i: number) => {
  const c = ballRGB(i);
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
};

let noiseTile: HTMLCanvasElement | null = null;
const getNoise = () => {
  if (noiseTile) return noiseTile;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const im = x.createImageData(128, 128);
  let seed = 12345;
  const r = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let i = 0; i < im.data.length; i += 4) {
    const v = 128 + (r() - 0.5) * 34;
    im.data[i] = v;
    im.data[i + 1] = v;
    im.data[i + 2] = v;
    im.data[i + 3] = 26;
  }
  x.putImageData(im, 0, 0);
  noiseTile = c;
  return c;
};

const rectS = (view: PoolView, x0: number, y0: number, x1: number, y1: number) => {
  const a = view.toS(x0, y0);
  const b = view.toS(x1, y1);
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
};

export const tableRect = rectS;

export const buildTable = (geo: PoolGeo, view: PoolView, dpr: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(view.cssW * dpr));
  c.height = Math.max(1, Math.round(view.cssH * dpr));
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { s } = view;
  const { L, W } = geo;
  const P = (x: number, y: number) => view.toS(x, y);
  const outer = rectS(view, -RAIL, -RAIL, L + RAIL, W + RAIL);
  const band = rectS(view, -CUSHION, -CUSHION, L + CUSHION, W + CUSHION);
  const field = rectS(view, 0, 0, L, W);
  const rr = RAIL * s * 0.55;

  // Mahogany Wood Rail
  const wood = ctx.createLinearGradient(outer.x, outer.y, outer.x + outer.w, outer.y + outer.h);
  wood.addColorStop(0, '#5e3519');
  wood.addColorStop(0.5, '#7d4621');
  wood.addColorStop(1, '#4a2911');
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, outer.x, outer.y, outer.w, outer.h, rr);
  ctx.fillStyle = wood;
  ctx.fill();
  ctx.restore();

  // Wood grain
  ctx.save();
  roundRect(ctx, outer.x, outer.y, outer.w, outer.h, rr);
  ctx.clip();
  ctx.globalAlpha = 0.16;
  const along = outer.w >= outer.h;
  for (let k = 0; k < 70; k += 1) {
    ctx.strokeStyle = k % 3 ? '#2a1507' : '#b0743f';
    ctx.lineWidth = 0.6 + (k % 4) * 0.35;
    ctx.beginPath();
    if (along) {
      const y = outer.y + (k / 70) * outer.h;
      ctx.moveTo(outer.x, y);
      ctx.bezierCurveTo(outer.x + outer.w * 0.3, y + 5, outer.x + outer.w * 0.6, y - 5, outer.x + outer.w, y + 2);
    } else {
      const x = outer.x + (k / 70) * outer.w;
      ctx.moveTo(x, outer.y);
      ctx.bezierCurveTo(x + 5, outer.y + outer.h * 0.3, x - 5, outer.y + outer.h * 0.6, x + 2, outer.y + outer.h);
    }
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  roundRect(ctx, outer.x + 1.5, outer.y + 1.5, outer.w - 3, outer.h - 3, rr * 0.9);
  ctx.strokeStyle = 'rgba(255,214,160,0.32)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Felt & Cushion
  ctx.fillStyle = '#0e5a2e';
  ctx.fillRect(band.x, band.y, band.w, band.h);
  const cx0 = field.x + field.w / 2;
  const cy0 = field.y + field.h / 2;
  const cloth = ctx.createRadialGradient(cx0, cy0, Math.min(field.w, field.h) * 0.08, cx0, cy0, Math.max(field.w, field.h) * 0.62);
  cloth.addColorStop(0, '#22a052');
  cloth.addColorStop(0.62, '#178641');
  cloth.addColorStop(1, '#106c34');
  ctx.fillStyle = cloth;
  ctx.fillRect(field.x, field.y, field.w, field.h);

  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  const pat = ctx.createPattern(getNoise(), 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(band.x, band.y, band.w, band.h);
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(band.x, band.y, band.w, band.h);

  // Cushion shadows & highlights
  ctx.save();
  ctx.lineCap = 'round';
  geo.segs.forEach((sg) => {
    if (!(Math.abs(sg.nx) > 0.999 || Math.abs(sg.ny) > 0.999)) return;
    const [x1, y1] = P(sg.px, sg.py);
    const [x2, y2] = P(sg.qx, sg.qy);
    const [nxs, nys] = view.dirS(sg.nx, sg.ny);
    ctx.strokeStyle = 'rgba(0,0,0,0.30)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x1 + nxs * 2, y1 + nys * 2);
    ctx.lineTo(x2 + nxs * 2, y2 + nys * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(170,255,200,0.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });
  ctx.restore();

  // Pockets
  geo.pockets.forEach((p) => {
    const corner = Math.abs(p.ax) > 0.1 && Math.abs(p.ay) > 0.1;
    const jaws = geo.segs.filter(
      (sg) =>
        Math.hypot(sg.px - p.mx, sg.py - p.my) < p.hw * 1.05 &&
        !(Math.abs(sg.nx) > 0.999 || Math.abs(sg.ny) > 0.999)
    );
    const hr = corner ? p.hw * 0.95 : p.hw * 0.88;
    const off = corner ? p.hw * 0.82 : p.hw * 0.66;
    const hcx = p.mx + p.ax * off;
    const hcy = p.my + p.ay * off;
    const [hx, hy] = P(hcx, hcy);

    ctx.beginPath();
    ctx.arc(hx, hy, hr * s * 1.16, 0, Math.PI * 2);
    ctx.fillStyle = '#22140b';
    ctx.fill();

    if (jaws.length === 2) {
      const a1 = P(jaws[0].px, jaws[0].py);
      const a2 = P(jaws[0].qx, jaws[0].qy);
      const b2 = P(jaws[1].qx, jaws[1].qy);
      const b1 = P(jaws[1].px, jaws[1].py);
      ctx.beginPath();
      ctx.moveTo(a1[0], a1[1]);
      ctx.lineTo(a2[0], a2[1]);
      ctx.lineTo(b2[0], b2[1]);
      ctx.lineTo(b1[0], b1[1]);
      ctx.closePath();
      const [m0x, m0y] = P(p.mx, p.my);
      const [m1x, m1y] = P(p.mx + p.ax * p.hw, p.my + p.ay * p.hw);
      const tg = ctx.createLinearGradient(m0x, m0y, m1x, m1y);
      tg.addColorStop(0, '#0b3d1f');
      tg.addColorStop(1, '#020604');
      ctx.fillStyle = tg;
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(hx, hy, hr * s, 0, Math.PI * 2);
    const hole = ctx.createRadialGradient(hx - hr * s * 0.2, hy - hr * s * 0.2, hr * s * 0.1, hx, hy, hr * s);
    hole.addColorStop(0, '#000');
    hole.addColorStop(0.8, '#040404');
    hole.addColorStop(1, '#181818');
    ctx.fillStyle = hole;
    ctx.fill();
    p.hole = [hcx, hcy, hr];
  });

  // Rail diamonds
  const diam = (x: number, y: number) => {
    const [dx, dy] = P(x, y);
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#f3e3c3';
    const r = Math.max(1.5, s * 0.006);
    ctx.fillRect(-r, -r, 2 * r, 2 * r);
    ctx.restore();
  };
  const dRail = CUSHION + (RAIL - CUSHION) * 0.5;
  for (let k = 1; k < 8; k += 1) {
    if (k === 4) continue;
    diam((L * k) / 8, -dRail);
    diam((L * k) / 8, W + dRail);
  }
  for (let k = 1; k < 4; k += 1) {
    diam(-dRail, (W * k) / 4);
    diam(L + dRail, (W * k) / 4);
  }

  // Head string & foot spot
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  const h1 = P(geo.headX, 0);
  const h2 = P(geo.headX, W);
  ctx.beginPath();
  ctx.moveTo(h1[0], h1[1]);
  ctx.lineTo(h2[0], h2[1]);
  ctx.stroke();
  ctx.setLineDash([]);
  const fs = P(geo.footX, W / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.arc(fs[0], fs[1], Math.max(1.5, s * 0.005), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Vignette
  ctx.save();
  const vg = ctx.createRadialGradient(cx0, cy0, Math.min(field.w, field.h) * 0.35, cx0, cy0, Math.max(field.w, field.h) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.20)');
  ctx.fillStyle = vg;
  ctx.fillRect(field.x, field.y, field.w, field.h);
  ctx.restore();

  return c;
};

const GLYPH = 48;
let glyphs: Record<number, Float32Array> | null = null;
const getGlyphs = () => {
  if (glyphs) return glyphs;
  glyphs = {};
  const c = document.createElement('canvas');
  c.width = c.height = GLYPH;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  for (let n = 1; n <= 15; n += 1) {
    x.clearRect(0, 0, GLYPH, GLYPH);
    x.fillStyle = '#000';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    const two = n >= 10;
    x.font = `900 ${two ? 26 : 31}px "Arial Black", Arial, sans-serif`;
    x.save();
    if (two) {
      x.translate(GLYPH / 2, GLYPH / 2 + 2);
      x.scale(0.86, 1);
      x.fillText(String(n), 0, 0);
    } else {
      x.fillText(String(n), GLYPH / 2, GLYPH / 2 + 2);
    }
    x.restore();
    const d = x.getImageData(0, 0, GLYPH, GLYPH).data;
    const a = new Float32Array(GLYPH * GLYPH);
    for (let i = 0; i < a.length; i += 1) a[i] = d[i * 4 + 3] / 255;
    glyphs[n] = a;
  }
  return glyphs;
};

const NUM_COS = Math.cos(0.43);
const NUM_SIN = Math.sin(0.43);
const DOT_COS = Math.cos(0.13);
const BAND = 0.52;

const buildPix = (rp: number, portrait: boolean) => {
  const S = Math.ceil(2 * rp + 3);
  const c = S / 2;
  const idx: number[] = [];
  const nt: number[] = [];
  const sh: number[] = [];
  const cov: number[] = [];
  let lx = -0.42;
  let ly = -0.58;
  let lz = 0.7;
  const ll = Math.hypot(lx, ly, lz);
  lx /= ll;
  ly /= ll;
  lz /= ll;
  let hx = lx;
  let hy = ly;
  let hz = lz + 1;
  const hl = Math.hypot(hx, hy, hz);
  hx /= hl;
  hy /= hl;
  hz /= hl;
  for (let j = 0; j < S; j += 1) {
    for (let i = 0; i < S; i += 1) {
      const px = i + 0.5 - c;
      const py = j + 0.5 - c;
      const dist = Math.hypot(px, py);
      const cv = Math.max(0, Math.min(1, rp - dist + 0.5));
      if (cv <= 0) continue;
      const rr = Math.min(0.9999, dist / rp);
      const sx = px / rp;
      const sy = py / rp;
      const nz = Math.sqrt(Math.max(0, 1 - rr * rr));
      const tx = portrait ? -sy : sx;
      const ty = portrait ? sx : -sy;
      const diff = Math.max(0, sx * lx + sy * ly + nz * lz);
      const spec = Math.max(0, sx * hx + sy * hy + nz * hz);
      const sp = spec ** 70 * 1.05 + spec ** 12 * 0.12;
      const rim = 0.72 + 0.28 * nz;
      idx.push((j * S + i) * 4);
      nt.push(tx, ty, nz);
      sh.push((0.3 + 0.8 * diff) * rim, sp);
      cov.push(cv);
    }
  }
  return {
    S,
    idx: Int32Array.from(idx),
    nt: Float32Array.from(nt),
    sh: Float32Array.from(sh),
    cov: Float32Array.from(cov),
  };
};

export class BallRenderer {
  key = '';
  rp = 12;
  pix: ReturnType<typeof buildPix> | null = null;
  sprites: { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D; im: ImageData }[] = [];
  lastQ: (Quat | null)[] = [];
  shadow: HTMLCanvasElement | null = null;

  setup(rp: number, portrait: boolean) {
    const key = `${rp.toFixed(2)}:${portrait ? 1 : 0}`;
    if (key === this.key) return;
    this.key = key;
    this.rp = rp;
    this.pix = buildPix(rp, portrait);
    const S = this.pix.S;
    this.sprites = [];
    for (let i = 0; i < 16; i += 1) {
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const ctx = c.getContext('2d')!;
      this.sprites.push({ c, ctx, im: ctx.createImageData(S, S) });
    }
    this.lastQ = new Array(16).fill(null);
    const sc = document.createElement('canvas');
    const SS = Math.ceil(rp * 3.4);
    sc.width = sc.height = SS;
    const sx = sc.getContext('2d')!;
    const g = sx.createRadialGradient(SS / 2, SS / 2, rp * 0.2, SS / 2, SS / 2, rp * 1.55);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.30)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    sx.fillStyle = g;
    sx.fillRect(0, 0, SS, SS);
    this.shadow = sc;
  }

  sprite(i: number, q: Quat) {
    const spr = this.sprites[i];
    const lq = this.lastQ[i];
    if (
      lq &&
      Math.abs(lq[0] - q[0]) < 1e-5 &&
      Math.abs(lq[1] - q[1]) < 1e-5 &&
      Math.abs(lq[2] - q[2]) < 1e-5 &&
      Math.abs(lq[3] - q[3]) < 1e-5
    ) {
      return spr.c;
    }
    this.lastQ[i] = [...q] as Quat;
    const [w, x, y, z] = q;
    const r00 = 1 - 2 * (y * y + z * z);
    const r01 = 2 * (x * y - w * z);
    const r02 = 2 * (x * z + w * y);
    const r10 = 2 * (x * y + w * z);
    const r11 = 1 - 2 * (x * x + z * z);
    const r12 = 2 * (y * z - w * x);
    const r20 = 2 * (x * z - w * y);
    const r21 = 2 * (y * z + w * x);
    const r22 = 1 - 2 * (x * x + y * y);
    const { idx, nt, sh, cov } = this.pix!;
    const d = spr.im.data;
    d.fill(0);
    const base = ballRGB(i);
    const stripe = i >= 9;
    const cue = i === 0;
    const glyph = i > 0 ? getGlyphs()[i] : null;
    const G1 = GLYPH - 1;
    for (let k = 0, n = idx.length; k < n; k += 1) {
      const tx = nt[k * 3];
      const ty = nt[k * 3 + 1];
      const tz = nt[k * 3 + 2];
      const bx = r00 * tx + r10 * ty + r20 * tz;
      const by = r01 * tx + r11 * ty + r21 * tz;
      const bz = r02 * tx + r12 * ty + r22 * tz;
      let cr: number;
      let cg: number;
      let cb: number;
      if (cue) {
        if (Math.abs(bz) > DOT_COS) {
          cr = 205;
          cg = 30;
          cb = 38;
        } else {
          cr = base[0];
          cg = base[1];
          cb = base[2];
        }
      } else {
        const az = Math.abs(bz);
        if (az > NUM_COS && glyph) {
          let u = bx / NUM_SIN;
          const v = by / NUM_SIN;
          if (bz < 0) u = -u;
          const gx = Math.round((u * 0.5 + 0.5) * G1);
          const gy = Math.round((0.5 - v * 0.5) * G1);
          const a = gx >= 0 && gx <= G1 && gy >= 0 && gy <= G1 ? glyph[gy * GLYPH + gx] : 0;
          const edge = Math.min(1, (az - NUM_COS) / 0.012);
          const wv = 244 * (1 - a) + 16 * a;
          const bgc = stripe ? (Math.abs(bx) < BAND ? base : BALL_COLORS[0]) : base;
          cr = bgc[0] + (wv - bgc[0]) * edge;
          cg = bgc[1] + (wv - bgc[1]) * edge;
          cb = bgc[2] + (wv - bgc[2]) * edge;
        } else if (stripe) {
          const c = Math.abs(bx) < BAND ? base : BALL_COLORS[0];
          cr = c[0];
          cg = c[1];
          cb = c[2];
        } else {
          cr = base[0];
          cg = base[1];
          cb = base[2];
        }
      }
      const shade = sh[k * 2];
      const spec = sh[k * 2 + 1] * 255;
      const o = idx[k];
      d[o] = Math.min(255, cr * shade + spec);
      d[o + 1] = Math.min(255, cg * shade + spec);
      d[o + 2] = Math.min(255, cb * shade + spec);
      d[o + 3] = cov[k] * 255;
    }
    spr.ctx.putImageData(spr.im, 0, 0);
    return spr.c;
  }

  draw(ctx: CanvasRenderingContext2D, i: number, q: Quat, X: number, Y: number, scale = 1, alpha = 1) {
    if (!this.pix) return;
    const c = this.sprite(i, q);
    const S = this.pix.S * scale;
    const a0 = ctx.globalAlpha;
    if (alpha < 1) ctx.globalAlpha = a0 * alpha;
    ctx.drawImage(c, X - S / 2, Y - S / 2, S, S);
    ctx.globalAlpha = a0;
  }

  drawShadow(ctx: CanvasRenderingContext2D, X: number, Y: number, scale = 1, alpha = 1) {
    if (!this.shadow) return;
    const SS = this.shadow.width * scale;
    const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * alpha;
    ctx.drawImage(this.shadow, X + this.rp * 0.22 - SS / 2, Y + this.rp * 0.3 - SS / 2, SS, SS);
    ctx.globalAlpha = a0;
  }
}

export const drawCue = (
  ctx: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  dx: number,
  dy: number,
  len: number,
  w0: number,
  alpha = 1
) => {
  const nx = -dy;
  const ny = dx;
  const w1 = w0 * 2.25;
  const at = (f: number) => [tx - dx * len * f, ty - dy * len * f];
  const wid = (f: number) => w0 + (w1 - w0) * f;
  const quad = (f0: number, f1: number, fill: string | CanvasGradient) => {
    const [ax, ay] = at(f0);
    const [cx, cy] = at(f1);
    const a = wid(f0) / 2;
    const b = wid(f1) / 2;
    ctx.beginPath();
    ctx.moveTo(ax + nx * a, ay + ny * a);
    ctx.lineTo(cx + nx * b, cy + ny * b);
    ctx.lineTo(cx - nx * b, cy - ny * b);
    ctx.lineTo(ax - nx * a, ay - ny * a);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.save();
  ctx.translate(w0 * 0.9, w0 * 1.4);
  ctx.globalAlpha *= 0.35;
  quad(0, 1, '#000');
  ctx.restore();
  const lin = (c0: string, c1: string, c2: string) => {
    const g = ctx.createLinearGradient(tx + nx * w1, ty + ny * w1, tx - nx * w1, ty - ny * w1);
    g.addColorStop(0, c0);
    g.addColorStop(0.45, c1);
    g.addColorStop(1, c2);
    return g;
  };
  quad(0.0, 0.006, '#2f6fd1');
  quad(0.006, 0.026, lin('#cfc8b6', '#fffaf0', '#bdb5a2'));
  quad(0.026, 0.58, lin('#b98d58', '#f1d6a5', '#a37845'));
  quad(0.58, 0.6, lin('#7c8088', '#e9edf2', '#6c7078'));
  quad(0.6, 0.94, lin('#2a120a', '#5c2a14', '#1e0c06'));
  quad(0.7, 0.73, lin('#8a6a2a', '#e8c873', '#7a5a22'));
  quad(0.94, 1.0, lin('#0b0b0c', '#2b2b2e', '#060606'));
  ctx.restore();
};

export const line = (
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 1.5,
  dash: number[] | null = null,
  glow = 0
) => {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = glow;
  }
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
};

export const ring = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  width = 1.5,
  fill: string | null = null,
  glow = 0
) => {
  ctx.save();
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = glow;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
};
