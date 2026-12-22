import React, { useEffect, useRef } from 'react';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Poly3D {
  pts: Vec3[];
  kind: 'gold-front' | 'gold-side' | 'gold-bevel' | 'crown-front' | 'crown-side' | 'ruby';
}

function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

// Build a 3D extruded prism with subtle chamfered front/back bevels from a CCW 2D polygon
function extrudePolygon(
  contour: Array<[number, number]>,
  halfDepth: number,
  bevelInset: number,
  bevelDepth: number,
  frontKind: Poly3D['kind'],
  sideKind: Poly3D['kind'],
  bevelKind: Poly3D['kind']
): Poly3D[] {
  const polys: Poly3D[] = [];
  const n = contour.length;
  if (n < 3) return polys;

  // Compute centroid for clean bevel inset
  let cx = 0;
  let cy = 0;
  for (const [x, y] of contour) {
    cx += x;
    cy += y;
  }
  cx /= n;
  cy /= n;

  const inner = contour.map(([x, y]): [number, number] => {
    const dx = x - cx;
    const dy = y - cy;
    const d = Math.hypot(dx, dy) || 1;
    const shrink = Math.min(bevelInset, d * 0.35);
    return [x - (dx / d) * shrink, y - (dy / d) * shrink];
  });

  const zOuter = halfDepth;
  const zInner = halfDepth + bevelDepth;

  // Front face (CCW at +zInner)
  polys.push({
    pts: inner.map(([x, y]) => ({ x, y, z: zInner })),
    kind: frontKind,
  });

  // Back face (reversed winding at -zInner)
  polys.push({
    pts: [...inner].reverse().map(([x, y]) => ({ x, y, z: -zInner })),
    kind: frontKind,
  });

  // Side walls + front/back bevel strips
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [x1, y1] = contour[i];
    const [x2, y2] = contour[j];
    const [ix1, iy1] = inner[i];
    const [ix2, iy2] = inner[j];

    // Extruded edge side wall
    polys.push({
      pts: [
        { x: x1, y: y1, z: -zOuter },
        { x: x2, y: y2, z: -zOuter },
        { x: x2, y: y2, z: zOuter },
        { x: x1, y: y1, z: zOuter },
      ],
      kind: sideKind,
    });

    if (bevelDepth > 0) {
      // Front chamfer bevel
      polys.push({
        pts: [
          { x: x1, y: y1, z: zOuter },
          { x: x2, y: y2, z: zOuter },
          { x: ix2, y: iy2, z: zInner },
          { x: ix1, y: iy1, z: zInner },
        ],
        kind: bevelKind,
      });
      // Back chamfer bevel
      polys.push({
        pts: [
          { x: ix1, y: iy1, z: -zInner },
          { x: ix2, y: iy2, z: -zInner },
          { x: x2, y: y2, z: -zOuter },
          { x: x1, y: y1, z: -zOuter },
        ],
        kind: bevelKind,
      });
    }
  }

  return polys;
}

// Build a 3D faceted octagonal ruby gem bipyramid centered at (cx, cy, 0)
function buildRubyGem(cx: number, cy: number, rx: number, ry: number, rz: number): Poly3D[] {
  const polys: Poly3D[] = [];
  const ring: Vec3[] = [
    { x: cx, y: cy - ry, z: 0 },
    { x: cx + rx * 0.72, y: cy - ry * 0.52, z: 0 },
    { x: cx + rx, y: cy, z: 0 },
    { x: cx + rx * 0.72, y: cy + ry * 0.52, z: 0 },
    { x: cx, y: cy + ry, z: 0 },
    { x: cx - rx * 0.72, y: cy + ry * 0.52, z: 0 },
    { x: cx - rx, y: cy, z: 0 },
    { x: cx - rx * 0.72, y: cy - ry * 0.52, z: 0 },
  ];

  // Table (flat sparkling front/back crown facets)
  const frontTable: Vec3[] = ring.map((p) => ({
    x: cx + (p.x - cx) * 0.48,
    y: cy + (p.y - cy) * 0.48,
    z: rz,
  }));
  const backTable: Vec3[] = ring.map((p) => ({
    x: cx + (p.x - cx) * 0.48,
    y: cy + (p.y - cy) * 0.48,
    z: -rz,
  }));

  polys.push({ pts: frontTable, kind: 'ruby' });
  polys.push({ pts: [...backTable].reverse(), kind: 'ruby' });

  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    polys.push({
      pts: [ring[i], ring[j], frontTable[j], frontTable[i]],
      kind: 'ruby',
    });
    polys.push({
      pts: [backTable[i], backTable[j], ring[j], ring[i]],
      kind: 'ruby',
    });
  }
  return polys;
}

// Prebuild the bespoke HugoGambling 3D Sculpted Crowned-H + Ruby Gem Mesh (in normalized coords -45..+45)
function buildHugoEmblemMesh(): Poly3D[] {
  const slant = (x: number, y: number): [number, number] => [x - y * 0.08, y];
  const polys: Poly3D[] = [];

  // 1. Left Sculpted Golden Pillar (sleek dynamic italic cut)
  const leftPillar: Array<[number, number]> = [
    slant(-30, -25),
    slant(-13, -25),
    slant(-13, 28),
    slant(-24, 34),
    slant(-30, 28),
  ];
  polys.push(...extrudePolygon(leftPillar, 6.2, 1.5, 1.8, 'gold-front', 'gold-side', 'gold-bevel'));

  // 2. Right Sculpted Golden Pillar
  const rightPillar: Array<[number, number]> = [
    slant(13, -25),
    slant(30, -25),
    slant(30, 28),
    slant(24, 34),
    slant(13, 28),
  ];
  polys.push(...extrudePolygon(rightPillar, 6.2, 1.5, 1.8, 'gold-front', 'gold-side', 'gold-bevel'));

  // 3. Heavy Beveled Crossbar Bridge
  const crossbar: Array<[number, number]> = [
    slant(-15, -6),
    slant(15, -6),
    slant(15, 9),
    slant(-15, 9),
  ];
  polys.push(...extrudePolygon(crossbar, 5.2, 1.0, 1.4, 'gold-front', 'gold-side', 'gold-bevel'));

  // 4. Sculpted 3-Point Royal Golden Crown (built from convex base + 3 crisp beveled peaks)
  const crownBase: Array<[number, number]> = [
    slant(-19, -35),
    slant(19, -35),
    slant(17, -28),
    slant(-17, -28),
  ];
  const crownCenterPeak: Array<[number, number]> = [
    slant(0, -48),
    slant(8.5, -34),
    slant(-8.5, -34),
  ];
  const crownLeftPeak: Array<[number, number]> = [
    slant(-22, -43),
    slant(-7, -34),
    slant(-18, -34),
  ];
  const crownRightPeak: Array<[number, number]> = [
    slant(22, -43),
    slant(18, -34),
    slant(7, -34),
  ];
  polys.push(...extrudePolygon(crownBase, 4.4, 0.8, 1.2, 'crown-front', 'crown-side', 'gold-bevel'));
  polys.push(...extrudePolygon(crownCenterPeak, 4.4, 0.8, 1.2, 'crown-front', 'crown-side', 'gold-bevel'));
  polys.push(...extrudePolygon(crownLeftPeak, 4.2, 0.7, 1.1, 'crown-front', 'crown-side', 'gold-bevel'));
  polys.push(...extrudePolygon(crownRightPeak, 4.2, 0.7, 1.1, 'crown-front', 'crown-side', 'gold-bevel'));

  // 5. Blazing 3D Faceted Crimson Ruby Gem inset in the center crossbar
  const [rcx, rcy] = slant(0, 1.5);
  polys.push(...buildRubyGem(rcx, rcy, 11.5, 14.5, 11.5));

  return polys;
}

const EMBLEM_MESH = buildHugoEmblemMesh();

const LIGHT_KEY = norm({ x: 0.42, y: -0.62, z: 0.78 });
const LIGHT_RIM = norm({ x: -0.68, y: 0.35, z: -0.52 });
const VIEW_DIR = { x: 0, y: 0, z: 1 };

function shadePolygon(kind: Poly3D['kind'], n: Vec3, shimmerPhase: number): { fill: string; stroke: string } {
  const ndl = Math.max(0, dot(n, LIGHT_KEY));
  const rim = Math.max(0, dot(n, LIGHT_RIM));

  // Blinn-Phong half-vector specular
  const halfVec = norm({
    x: LIGHT_KEY.x + VIEW_DIR.x,
    y: LIGHT_KEY.y + VIEW_DIR.y,
    z: LIGHT_KEY.z + VIEW_DIR.z,
  });
  const spec = Math.pow(Math.max(0, dot(n, halfVec)), kind === 'ruby' ? 18 : 16);

  // Subtle animated glossy specular sweep across faces
  const sweep = Math.max(0, Math.sin(shimmerPhase + n.x * 2.4 - n.y * 1.4));
  const sweepBoost = Math.pow(sweep, 6) * 0.24;

  if (kind === 'ruby') {
    const r = Math.min(255, Math.round(145 + ndl * 110 + spec * 130 + sweepBoost * 90));
    const g = Math.min(255, Math.round(12 + ndl * 34 + spec * 150 + rim * 28));
    const b = Math.min(255, Math.round(52 + ndl * 62 + spec * 165 + rim * 75));
    return {
      fill: `rgb(${r},${g},${b})`,
      stroke: `rgba(255,180,205,${(0.28 + spec * 0.45).toFixed(2)})`,
    };
  }

  const isSide = kind === 'gold-side' || kind === 'crown-side';
  const isBevel = kind === 'gold-bevel';
  const baseL = isSide ? 0.22 : isBevel ? 0.42 : 0.34;
  const diff = baseL + ndl * (isSide ? 0.62 : 0.68) + sweepBoost;

  const r = Math.min(255, Math.round(168 * diff + 125 * ndl + spec * 145 + rim * 38));
  const g = Math.min(255, Math.round(88 * diff + 112 * ndl + spec * 132 + rim * 22));
  const b = Math.min(255, Math.round(10 * diff + 18 * ndl + spec * 110 + rim * 72));

  return {
    fill: `rgb(${r},${g},${b})`,
    stroke:
      kind === 'gold-bevel' || kind === 'crown-front'
        ? `rgba(255,244,185,${(0.22 + spec * 0.5).toFixed(2)})`
        : `rgba(255,212,92,${(0.14 + ndl * 0.2).toFixed(2)})`,
  };
}

interface SparkParticle {
  angle: number;
  speed: number;
  radiusX: number;
  radiusZ: number;
  yBase: number;
  yAmp: number;
  size: number;
  isRuby: boolean;
}

const SPARK_SEEDS: SparkParticle[] = [
  { angle: 0.2, speed: 0.9, radiusX: 43, radiusZ: 38, yBase: -24, yAmp: 7, size: 2.6, isRuby: false },
  { angle: 1.5, speed: -0.75, radiusX: 46, radiusZ: 40, yBase: 14, yAmp: 9, size: 2.2, isRuby: true },
  { angle: 2.8, speed: 1.05, radiusX: 39, radiusZ: 34, yBase: -6, yAmp: 11, size: 2.9, isRuby: false },
  { angle: 4.1, speed: -0.85, radiusX: 44, radiusZ: 36, yBase: 26, yAmp: 6, size: 2.0, isRuby: false },
  { angle: 5.2, speed: 0.72, radiusX: 41, radiusZ: 42, yBase: -34, yAmp: 5, size: 2.3, isRuby: true },
  { angle: 0.9, speed: -1.15, radiusX: 48, radiusZ: 32, yBase: 4, yAmp: 8, size: 1.8, isRuby: false },
  { angle: 3.5, speed: 0.82, radiusX: 37, radiusZ: 44, yBase: -16, yAmp: 10, size: 2.1, isRuby: false },
  { angle: 5.8, speed: -0.95, radiusX: 45, radiusZ: 37, yBase: 20, yAmp: 7, size: 2.4, isRuby: true },
];

export interface HugoEmblem3DProps {
  size?: number;
  className?: string;
  interactive?: boolean;
  speedMultiplier?: number;
}

/**
 * True 60fps 3D-extruded spinning Golden Crowned-H + Faceted Ruby Core Emblem.
 * Signature HugoGambling 3D retina brand emblem.
 */
export const HugoEmblem3D: React.FC<HugoEmblem3DProps> = ({
  size = 86,
  className = '',
  interactive = true,
  speedMultiplier = 1,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    let rafId = 0;
    let lastTs = performance.now();
    let angleY = 0.35;
    let currentSpeed = 1.12 * speedMultiplier;
    let elapsed = 0;

    const scale = size / 116;
    const fov = 320;

    const rotatePt = (p: Vec3, cosY: number, sinY: number, cosX: number, sinX: number, cosZ: number, sinZ: number): Vec3 => {
      // Y-axis spin
      const x1 = p.x * cosY + p.z * sinY;
      const z1 = -p.x * sinY + p.z * cosY;
      const y1 = p.y;
      // X-axis cinematic tilt
      const y2 = y1 * cosX - z1 * sinX;
      const z2 = y1 * sinX + z1 * cosX;
      const x2 = x1;
      // Z-axis subtle royal sway
      const x3 = x2 * cosZ - y2 * sinZ;
      const y3 = x2 * sinZ + y2 * cosZ;
      return { x: x3, y: y3, z: z2 };
    };

    const drawOrbitArc = (half: 'back' | 'front', t: number, cx: number, cy: number, boost: number) => {
      const rx = 46 * scale;
      const ry = 13.5 * scale;
      const tilt = -0.24;

      ctx.save();
      ctx.translate(cx, cy + 4 * scale);
      ctx.rotate(tilt);

      ctx.beginPath();
      if (half === 'back') {
        ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2);
      } else {
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI);
      }
      ctx.strokeStyle =
        half === 'front'
          ? `rgba(255, 206, 84, ${(0.34 + boost * 0.25).toFixed(2)})`
          : `rgba(173, 145, 255, ${(0.18 + boost * 0.14).toFixed(2)})`;
      ctx.lineWidth = Math.max(1, 1.35 * scale);
      ctx.stroke();

      // Traveling comet glint along orbital ring
      const cometA = (t * 2.1) % (Math.PI * 2);
      const isFront = cometA >= 0 && cometA <= Math.PI;
      if ((half === 'front' && isFront) || (half === 'back' && !isFront)) {
        const px = Math.cos(cometA) * rx;
        const py = Math.sin(cometA) * ry;
        const grad = ctx.createRadialGradient(px, py, 0, px, py, 6 * scale);
        grad.addColorStop(0, 'rgba(255, 250, 210, 0.95)');
        grad.addColorStop(0.45, 'rgba(252, 163, 30, 0.55)');
        grad.addColorStop(1, 'rgba(252, 163, 30, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, 6 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawSpark = (
      sx: number,
      sy: number,
      sz: number,
      r: number,
      isRuby: boolean,
      pulse: number
    ) => {
      const pScale = fov / (fov - sz);
      const x = sx * pScale * scale + size / 2;
      const y = sy * pScale * scale + size / 2;
      const rad = Math.max(0.8, r * pScale * scale * (0.75 + 0.35 * pulse));
      const alpha = Math.max(0.2, Math.min(0.95, 0.55 + (sz / 60) * 0.35));

      ctx.save();
      ctx.translate(x, y);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rad * 2.8);
      if (isRuby) {
        grad.addColorStop(0, `rgba(255, 195, 215, ${alpha.toFixed(2)})`);
        grad.addColorStop(0.4, `rgba(255, 42, 109, ${(alpha * 0.7).toFixed(2)})`);
        grad.addColorStop(1, 'rgba(255, 42, 109, 0)');
      } else {
        grad.addColorStop(0, `rgba(255, 252, 224, ${alpha.toFixed(2)})`);
        grad.addColorStop(0.4, `rgba(252, 163, 30, ${(alpha * 0.7).toFixed(2)})`);
        grad.addColorStop(1, 'rgba(252, 163, 30, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Tiny 4-point diamond star core
      ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(0, -rad * 1.35);
      ctx.lineTo(rad * 0.42, 0);
      ctx.lineTo(0, rad * 1.35);
      ctx.lineTo(-rad * 0.42, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      elapsed += dt;

      const targetSpeed = (hoverRef.current ? 3.2 : 1.15) * speedMultiplier;
      currentSpeed += (targetSpeed - currentSpeed) * Math.min(1, dt * 6);
      angleY += currentSpeed * dt;

      const boost = hoverRef.current ? 1 : 0;
      const bobY = Math.sin(elapsed * 2.0) * 2.4;
      const tiltX = 0.17 + Math.sin(elapsed * 1.25) * 0.05;
      const swayZ = Math.sin(elapsed * 1.45) * 0.065;

      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const cosX = Math.cos(tiltX);
      const sinX = Math.sin(tiltX);
      const cosZ = Math.cos(swayZ);
      const sinZ = Math.sin(swayZ);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2 + bobY * scale;

      // 1. Volumetric golden-violet aura halo
      const haloR = size * 0.48;
      const pulse = 0.92 + Math.sin(elapsed * 2.6) * 0.08;
      const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, haloR * pulse);
      halo.addColorStop(0, `rgba(255, 200, 72, ${(0.34 + boost * 0.16).toFixed(2)})`);
      halo.addColorStop(0.45, `rgba(252, 140, 20, ${(0.16 + boost * 0.08).toFixed(2)})`);
      halo.addColorStop(0.75, 'rgba(147, 126, 236, 0.07)');
      halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();

      // 2. Back half of tilted orbital energy ring
      drawOrbitArc('back', elapsed, cx, cy, boost);

      // Compute orbiting sparks (split behind/front of emblem)
      const sparks = SPARK_SEEDS.map((sp, i) => {
        const a = sp.angle + elapsed * sp.speed * (1 + boost * 0.65);
        const sx = Math.cos(a) * sp.radiusX;
        const sz = Math.sin(a) * sp.radiusZ;
        const sy = sp.yBase + Math.sin(elapsed * 2.1 + i) * sp.yAmp + bobY;
        const spPulse = 0.5 + 0.5 * Math.sin(elapsed * 4.5 + i * 1.7);
        return { sx, sy, sz, size: sp.size, isRuby: sp.isRuby, spPulse };
      });

      for (const sp of sparks) {
        if (sp.sz < 0) drawSpark(sp.sx, sp.sy, sp.sz, sp.size, sp.isRuby, sp.spPulse);
      }

      // 3. Transform, back-face cull, and Z-sort all 3D polygons
      const drawList: Array<{
        projected: Array<[number, number]>;
        avgZ: number;
        fill: string;
        stroke: string;
        isRuby: boolean;
      }> = [];

      for (const poly of EMBLEM_MESH) {
        const world = poly.pts.map((p) => {
          const r = rotatePt(p, cosY, sinY, cosX, sinX, cosZ, sinZ);
          return { x: r.x, y: r.y + bobY, z: r.z };
        });

        const e1 = sub(world[1], world[0]);
        const e2 = sub(world[2], world[0]);
        const normal = norm(cross(e1, e2));

        // Perspective projection
        let avgZ = 0;
        const projected: Array<[number, number]> = world.map((w) => {
          avgZ += w.z;
          const pScale = fov / (fov - w.z);
          return [cx + w.x * pScale * scale, size / 2 + w.y * pScale * scale];
        });
        avgZ /= world.length;

        // Screen-space winding check for clean back-face culling
        const area =
          (projected[1][0] - projected[0][0]) * (projected[2][1] - projected[0][1]) -
          (projected[1][1] - projected[0][1]) * (projected[2][0] - projected[0][0]);
        if (area < -0.1) continue;

        const { fill, stroke } = shadePolygon(poly.kind, normal, elapsed * 2.4);
        drawList.push({
          projected,
          avgZ,
          fill,
          stroke,
          isRuby: poly.kind === 'ruby',
        });
      }

      drawList.sort((a, b) => a.avgZ - b.avgZ);

      // Subtle warm drop glow on the extruded 3D silhouette
      ctx.save();
      ctx.shadowColor = hoverRef.current ? 'rgba(255, 188, 52, 0.55)' : 'rgba(252, 163, 30, 0.34)';
      ctx.shadowBlur = Math.max(4, 10 * scale);
      for (const item of drawList) {
        ctx.beginPath();
        ctx.moveTo(item.projected[0][0], item.projected[0][1]);
        for (let k = 1; k < item.projected.length; k++) {
          ctx.lineTo(item.projected[k][0], item.projected[k][1]);
        }
        ctx.closePath();
        ctx.fillStyle = item.fill;
        ctx.fill();
        ctx.strokeStyle = item.stroke;
        ctx.lineWidth = Math.max(0.65, 0.9 * scale);
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.restore();

      // 4. Front half of tilted orbital energy ring + foreground sparks
      drawOrbitArc('front', elapsed, cx, cy, boost);
      for (const sp of sparks) {
        if (sp.sz >= 0) drawSpark(sp.sx, sp.sy, sp.sz, sp.size, sp.isRuby, sp.spPulse);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [size, speedMultiplier]);

  return (
    <canvas
      ref={canvasRef}
      className={`hg-emblem-3d ${className}`}
      width={size}
      height={size}
      aria-label="HugoGambling 3D Emblem"
      onMouseEnter={interactive ? () => (hoverRef.current = true) : undefined}
      onMouseLeave={interactive ? () => (hoverRef.current = false) : undefined}
      style={{
        width: size,
        height: size,
        display: 'block',
        flexShrink: 0,
      }}
    />
  );
};

export interface BrandWordmarkProps {
  size?: 'sidebar' | 'footer' | 'splash' | 'signin';
  showTagline?: boolean;
}

/**
 * Flagship sculpted HUGOGAMBLING metallic wordmark lockup with animated glossy gold sheen.
 */
export const BrandWordmark: React.FC<BrandWordmarkProps> = ({ size = 'sidebar', showTagline }) => {
  const withTag = showTagline ?? (size === 'sidebar' || size === 'signin' || size === 'splash');
  const tapTimesRef = useRef<number[]>([]);

  const handleTagClick = (e: React.MouseEvent) => {
    if (size !== 'sidebar') return;
    e.stopPropagation();
    const now = Date.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent;
    if (recent.length >= 5) {
      tapTimesRef.current = [];
      window.dispatchEvent(new CustomEvent('hg:sys:diag'));
    }
  };

  return (
    <div className={`hg-brand-lockup ${size}`} aria-label="HugoGambling">
      <div className="hg-brand-title-row">
        <span className="hg-brand-hugo" data-text="HUGO">
          HUGO
        </span>
        <span className="hg-brand-gambling" data-text="GAMBLING">
          GAMBLING
        </span>
      </div>
      {withTag && (
        <div
          className="hg-brand-tagline"
          aria-hidden="true"
          onClick={handleTagClick}
          style={{ cursor: 'default', userSelect: 'none' }}
        >
          <span className="hg-tag-line left" />
          <span className="hg-tag-diamond" />
          <span className="hg-tag-text">HUGOSMP</span>
          <span className="hg-tag-diamond" />
          <span className="hg-tag-line right" />
        </div>
      )}
    </div>
  );
};

export interface HugoJackpotEmblemProps {
  size?: number;
  active?: boolean;
  className?: string;
}

interface Slab2D {
  // 4 corners in CCW order (screen coords: +x right, +y down)
  pts: Array<[number, number]>;
  // Which edges (0..3) are exterior borders (skip interior crossbar-to-pillar joints!)
  exteriorEdges: [boolean, boolean, boolean, boolean];
  cx: number;
}

// Exact 1:1 clean bold racing-italic H split into 3 disjoint convex slabs for exact BSP 3D visibility
function buildSuperHSlabs(): Slab2D[] {
  const slant = (x: number, y: number): [number, number] => [x - y * 0.24, y];
  const yTop = -36;
  const yBarTop = -9;
  const yBarBot = 9;
  const yBot = 36;

  // Left pillar: x in [-32, -11]
  const leftLeg: Slab2D = {
    pts: [slant(-32, yTop), slant(-11, yTop), slant(-11, yBot), slant(-32, yBot)],
    exteriorEdges: [true, true, true, true],
    cx: -21.5,
  };
  // Center crossbar: x in [-11.4, 11.4] (tiny 0.4 overlap eliminates hairline anti-aliasing gaps)
  const crossbar: Slab2D = {
    pts: [slant(-11.4, yBarTop), slant(11.4, yBarTop), slant(11.4, yBarBot), slant(-11.4, yBarBot)],
    exteriorEdges: [true, false, true, false],
    cx: 0,
  };
  // Right pillar: x in [11, 32]
  const rightLeg: Slab2D = {
    pts: [slant(11, yTop), slant(32, yTop), slant(32, yBot), slant(11, yBot)],
    exteriorEdges: [true, true, true, true],
    cx: 21.5,
  };

  return [leftLeg, crossbar, rightLeg];
}

const SUPER_H_SLABS = buildSuperHSlabs();
const SUPER_H_LIGHT_KEY = norm({ x: 0.35, y: -0.58, z: 0.74 });
const SUPER_H_LIGHT_RIM = norm({ x: -0.65, y: 0.25, z: -0.55 });

/**
 * 1:1 3D-Extruded Golden Italic H for Cases & Case Battles Jackpot (replaces legacy super-r.gif).
 * - active=false: crisp static 3D-beveled Gold H (matching super-r-still.png).
 * - active=true: exact 1:1 2600ms 360° 3D Y-axis extruded gold spin choreography (matching super-r.gif).
 */
export const HugoJackpotEmblem: React.FC<HugoJackpotEmblemProps> = ({
  size = 92,
  active = false,
  className = '',
}) => {
  const uid = React.useId().replace(/:/g, '');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const halfD = 10.5; // Thick 3D extruded gold depth matching super-r.gif frames 3-7
    const fov = 300;
    const baseScale = size / 106;
    const startTime = performance.now();
    const totalMs = 2600;
    let rafId = 0;

    const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const easeOutBack = (t: number) => {
      const c1 = 1.45;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    };

    const rotPt = (x: number, y: number, z: number, cosY: number, sinY: number, cosX: number, sinX: number): Vec3 => {
      const x1 = x * cosY + z * sinY;
      const z1 = -x * sinY + z * cosY;
      const y2 = y * cosX - z1 * sinX;
      const z2 = y * sinX + z1 * cosX;
      return { x: x1, y: y2, z: z2 };
    };

    const render = (now: number) => {
      const p = Math.min(1, (now - startTime) / totalMs);

      // Exact 1:1 super-r.gif motion curve: wind-up -> weighty 360° 3D Y-spin -> clean elastic settle -> proud hold
      let rotYDeg = 0;
      let rotXDeg = 0;
      let sc = 1;

      if (p < 0.08) {
        const u = easeInOutCubic(p / 0.08);
        rotYDeg = -18 * u;
        rotXDeg = 5 * u;
        sc = 1 - 0.04 * u;
      } else if (p < 0.72) {
        const u = easeInOutCubic((p - 0.08) / 0.64);
        rotYDeg = -18 + 394 * u; // -18° -> +376°
        rotXDeg = 5 * Math.cos(u * Math.PI * 1.5);
        sc = 0.96 + 0.16 * Math.sin(u * Math.PI) + 0.04 * u;
      } else if (p < 0.88) {
        const u = easeOutBack((p - 0.72) / 0.16);
        rotYDeg = 376 - 16 * u; // Settle cleanly to 360° (front-facing!)
        rotXDeg = -2 * (1 - u);
        sc = 1.0 + 0.04 * (1 - u);
      } else {
        rotYDeg = 360;
        rotXDeg = 0;
        sc = 1.0;
      }

      const ry = (rotYDeg * Math.PI) / 180;
      const rx = (rotXDeg * Math.PI) / 180;
      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);
      const cosX = Math.cos(rx);
      const sinX = Math.sin(rx);
      const scale = baseScale * sc;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;

      const project = (v: Vec3): [number, number] => {
        const ps = fov / (fov - v.z);
        return [cx + v.x * ps * scale, cy + v.y * ps * scale];
      };

      // Exact BSP back-to-front slab order based on rotated X-axis depth
      const orderedSlabs =
        sinY >= 0 ? [SUPER_H_SLABS[2], SUPER_H_SLABS[1], SUPER_H_SLABS[0]] : [SUPER_H_SLABS[0], SUPER_H_SLABS[1], SUPER_H_SLABS[2]];

      // Front (+z) and Back (-z) face normals in world space
      const frontNorm = norm(rotPt(0, 0, 1, cosY, sinY, cosX, sinX));
      const backNorm = norm(rotPt(0, 0, -1, cosY, sinY, cosX, sinX));
      const showFrontCap = frontNorm.z >= 0;
      const capZ = showFrontCap ? halfD : -halfD;
      const capNorm = showFrontCap ? frontNorm : backNorm;

      // Subtle warm glow behind the 3D golden H
      ctx.shadowColor = 'rgba(255, 165, 16, 0.58)';
      ctx.shadowBlur = Math.max(6, 13 * baseScale);

      // Vertical gold gradient shared across all 3 front slabs (seamless unified H face!)
      const capNdl = Math.max(0.2, dot(capNorm, SUPER_H_LIGHT_KEY));
      const capBoost = 0.86 + 0.22 * capNdl;
      const topR = Math.min(255, Math.round(255 * capBoost));
      const topG = Math.min(255, Math.round(240 * capBoost));
      const topB = Math.min(255, Math.round(28 * capBoost));
      const midR = Math.min(255, Math.round(255 * capBoost));
      const midG = Math.min(255, Math.round(188 * capBoost));
      const midB = Math.min(255, Math.round(10 * capBoost));
      const botR = Math.min(255, Math.round(255 * capBoost));
      const botG = Math.min(255, Math.round(140 * capBoost));
      const botB = Math.min(255, Math.round(5 * capBoost));

      const faceGrad = ctx.createLinearGradient(0, cy - 38 * scale, 0, cy + 38 * scale);
      faceGrad.addColorStop(0, `rgb(${topR},${topG},${topB})`);
      faceGrad.addColorStop(0.52, `rgb(${midR},${midG},${midB})`);
      faceGrad.addColorStop(1, `rgb(${botR},${botG},${botB})`);

      // Pass 1: Draw all slabs in exact BSP back-to-front order (side walls first, then cap)
      for (const slab of orderedSlabs) {
        const n = slab.pts.length;

        // Collect & draw visible exterior side walls of this slab
        const sideWalls: Array<{ proj: Array<[number, number]>; avgZ: number; fill: string; stroke: string }> = [];
        for (let i = 0; i < n; i++) {
          if (!slab.exteriorEdges[i]) continue;
          const j = (i + 1) % n;
          const [x1, y1] = slab.pts[i];
          const [x2, y2] = slab.pts[j];

          const p0 = rotPt(x1, y1, -halfD, cosY, sinY, cosX, sinX);
          const p1 = rotPt(x2, y2, -halfD, cosY, sinY, cosX, sinX);
          const p2 = rotPt(x2, y2, halfD, cosY, sinY, cosX, sinX);
          const p3 = rotPt(x1, y1, halfD, cosY, sinY, cosX, sinX);

          // Outward normal of edge (x1,y1)->(x2,y2) in CW screen-Y-down polygon is (y2-y1, -(x2-x1))
          const outLocal = norm({ x: y2 - y1, y: -(x2 - x1), z: 0 });
          const outWorld = norm(rotPt(outLocal.x, outLocal.y, 0, cosY, sinY, cosX, sinX));
          if (outWorld.z <= -0.02) continue;

          const ndl = Math.max(0, dot(outWorld, SUPER_H_LIGHT_KEY));
          const rim = Math.max(0, dot(outWorld, SUPER_H_LIGHT_RIM));
          const halfV = norm({ x: SUPER_H_LIGHT_KEY.x, y: SUPER_H_LIGHT_KEY.y, z: SUPER_H_LIGHT_KEY.z + 1 });
          const spec = Math.pow(Math.max(0, dot(outWorld, halfV)), 14);

          const sr = Math.min(255, Math.round(196 + ndl * 59 + spec * 90 + rim * 20));
          const sg = Math.min(255, Math.round(78 + ndl * 84 + spec * 110 + rim * 12));
          const sb = Math.min(255, Math.round(4 + ndl * 18 + spec * 85));

          sideWalls.push({
            proj: [project(p0), project(p1), project(p2), project(p3)],
            avgZ: (p0.z + p1.z + p2.z + p3.z) / 4,
            fill: `rgb(${sr},${sg},${sb})`,
            stroke: `rgba(175, 65, 0, 0.55)`,
          });
        }

        sideWalls.sort((a, b) => a.avgZ - b.avgZ);
        for (const w of sideWalls) {
          ctx.beginPath();
          ctx.moveTo(w.proj[0][0], w.proj[0][1]);
          ctx.lineTo(w.proj[1][0], w.proj[1][1]);
          ctx.lineTo(w.proj[2][0], w.proj[2][1]);
          ctx.lineTo(w.proj[3][0], w.proj[3][1]);
          ctx.closePath();
          ctx.fillStyle = w.fill;
          ctx.fill();
          ctx.strokeStyle = w.stroke;
          ctx.lineWidth = Math.max(0.8, 1.1 * baseScale);
          ctx.lineJoin = 'round';
          ctx.stroke();
        }

        // Draw visible front/back cap for this slab
        const capProj = slab.pts.map(([x, y]) => project(rotPt(x, y, capZ, cosY, sinY, cosX, sinX)));
        ctx.save();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.moveTo(capProj[0][0], capProj[0][1]);
        for (let k = 1; k < capProj.length; k++) ctx.lineTo(capProj[k][0], capProj[k][1]);
        ctx.closePath();
        ctx.fillStyle = faceGrad;
        ctx.fill();

        // Crisp subtle bevel border only along true exterior edges (zero seam across crossbar joints)
        ctx.strokeStyle = 'rgba(214, 92, 4, 0.85)';
        ctx.lineWidth = Math.max(1, 1.5 * baseScale);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          if (!slab.exteriorEdges[i]) continue;
          const j = (i + 1) % n;
          // Skip interior crossbar junction segment on inner pillar edges
          const isLeftInner = slab.cx < -1 && i === 1;
          const isRightInner = slab.cx > 1 && i === 3;
          if (isLeftInner || isRightInner) {
            const pA = capProj[i];
            const pB = capProj[j];
            // y goes -36 -> +36 (bar is -9..+9 => t in [0.375, 0.625])
            const t1 = 0.375;
            const t2 = 0.625;
            ctx.moveTo(pA[0], pA[1]);
            ctx.lineTo(pA[0] + (pB[0] - pA[0]) * t1, pA[1] + (pB[1] - pA[1]) * t1);
            ctx.moveTo(pA[0] + (pB[0] - pA[0]) * t2, pA[1] + (pB[1] - pA[1]) * t2);
            ctx.lineTo(pB[0], pB[1]);
          } else {
            ctx.moveTo(capProj[i][0], capProj[i][1]);
            ctx.lineTo(capProj[j][0], capProj[j][1]);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();

      if (p < 1) {
        rafId = requestAnimationFrame(render);
      }
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [active, size]);

  if (active) {
    return (
      <div
        className={`hg-jp-emblem is-active ${className}`}
        style={{ width: size, height: size }}
        aria-label="HugoGambling Jackpot H"
      >
        <canvas
          ref={canvasRef}
          width={size}
          height={size}
          style={{ width: size, height: size, display: 'block' }}
        />
      </div>
    );
  }

  // Idle / Spinning static 3D-beveled Gold H (1:1 counterpart of super-r-still.png)
  return (
    <div
      className={`hg-jp-emblem ${className}`}
      style={{ width: size, height: size }}
      aria-label="HugoGambling Jackpot H"
    >
      <svg
        className="hg-jp-svg"
        viewBox="0 0 100 100"
        width={size}
        height={size}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id={`shGold-${uid}`} x1="50" y1="12" x2="50" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFF426" />
            <stop offset="52%" stopColor="#FFBC0A" />
            <stop offset="100%" stopColor="#FF8D04" />
          </linearGradient>
        </defs>
        {/* Subtle 3D Extruded Orange Depth Offset (matching super-r-still.png bevel) */}
        <polygon
          points="27.2,17 48.2,17 41.8,44 63.8,44 70.2,17 91.2,17 74.0,89 53.0,89 59.7,61 37.7,61 31.0,89 10.0,89"
          fill="#CC5602"
        />
        {/* Clean Bright Yellow-Gold Slanted Italic H Front Face */}
        <polygon
          points="26.6,14 47.6,14 41.2,41 63.2,41 69.6,14 90.6,14 73.4,86 52.4,86 59.1,58 37.1,58 30.4,86 9.4,86"
          fill={`url(#shGold-${uid})`}
          stroke="#DF6B04"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
