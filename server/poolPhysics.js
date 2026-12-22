/**
 * Server-Authoritative 8-Ball Pool Physics Engine for HugoGambling
 * - Exact standard table geometry (L=2.24m, W=1.12m, R=0.028575m, 6 pockets, 18 cushion/jaw segments)
 * - Simulates cue spin (follow, draw, side english), sliding->rolling friction, elastic ball-ball impacts,
 *   cushion rebounds with spin deflection, and pocket capture
 * - Emits the exact compact piecewise-constant-acceleration `fr`, `ev`, and `pots` arrays consumed by
 *   the 60fps 3D Quaternion Canvas renderer (`render.js` + `playback.js` + `geom.js`)
 * - Includes on-demand AI Bot shot solver (ONLY invoked when user clicks Play vs Bot / Call Bot!)
 */

const L = 2.24;
const W = 1.12;
const R = 0.028575;
const HEAD_X = 0.56;
const FOOT_X = 1.68;
const V_MIN = 0.38;
const V_MAX = 5.45;
const POW_EXP = 1.45;
const TIP = 0.72;

const G = 9.81;
const MU_SLIDE = 0.21;
const MU_ROLL = 0.017;
const MU_SPIN = 0.044;
const REST_BALL = 0.96;
const REST_RAIL = 0.81;
const STOP_V = 0.012;
const STOP_W = 0.15;

function buildPoolGeo() {
  const S2 = Math.SQRT1_2;
  const hwC = 0.062; // corner mouth half-width
  const hwS = 0.064; // side mouth half-width
  const gapC = hwC * Math.SQRT2; // rail cutout distance from corner along each axis (~0.088m)
  const gapS = hwS; // side pocket half-cutout along X
  const jawD = 0.046; // jaw throat depth behind rail

  // 6 pockets: [mx, my, ax, ay, hw, dc]
  const pockets = [
    [0, 0, -S2, -S2, hwC, 0.026],       // 0: bottom-left
    [L / 2, 0, 0, -1, hwS, 0.022],      // 1: bottom-middle
    [L, 0, S2, -S2, hwC, 0.026],        // 2: bottom-right
    [0, W, -S2, S2, hwC, 0.026],        // 3: top-left
    [L / 2, W, 0, 1, hwS, 0.022],       // 4: top-middle
    [L, W, S2, S2, hwC, 0.026],         // 5: top-right
  ];

  // 6 main cushion rail segments: [px, py, qx, qy, nx, ny] (normal points inward into table!)
  const segs = [
    // Bottom rails (y = 0, normal +y)
    [gapC, 0, L / 2 - gapS, 0, 0, 1],
    [L / 2 + gapS, 0, L - gapC, 0, 0, 1],
    // Top rails (y = W, normal -y)
    [gapC, W, L / 2 - gapS, W, 0, -1],
    [L / 2 + gapS, W, L - gapC, W, 0, -1],
    // Left rail (x = 0, normal +x)
    [0, gapC, 0, W - gapC, 1, 0],
    // Right rail (x = L, normal -x)
    [L, gapC, L, W - gapC, -1, 0],
  ];

  // Add 12 angled pocket jaw segments (2 per pocket) so render.js draws clean pocket throats & balls funnel in
  const addJaw = (px, py, qx, qy, towardX, towardY) => {
    const dx = qx - px;
    const dy = qy - py;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    // orient normal toward table/pocket centerline
    const mx = (px + qx) / 2;
    const my = (py + qy) / 2;
    if (nx * (towardX - mx) + ny * (towardY - my) < 0) {
      nx = -nx;
      ny = -ny;
    }
    segs.push([px, py, qx, qy, nx, ny]);
  };

  // Corner 0 (0,0)
  addJaw(gapC, 0, gapC - jawD * 0.72, -jawD, 0, 0);
  addJaw(0, gapC, -jawD, gapC - jawD * 0.72, 0, 0);
  // Side 1 (L/2, 0)
  addJaw(L / 2 - gapS, 0, L / 2 - gapS * 0.82, -jawD, L / 2, -jawD);
  addJaw(L / 2 + gapS, 0, L / 2 + gapS * 0.82, -jawD, L / 2, -jawD);
  // Corner 2 (L,0)
  addJaw(L - gapC, 0, L - gapC + jawD * 0.72, -jawD, L, 0);
  addJaw(L, gapC, L + jawD, gapC - jawD * 0.72, L, 0);
  // Corner 3 (0,W)
  addJaw(gapC, W, gapC - jawD * 0.72, W + jawD, 0, W);
  addJaw(0, W - gapC, -jawD, W - gapC + jawD * 0.72, 0, W);
  // Side 4 (L/2, W)
  addJaw(L / 2 - gapS, W, L / 2 - gapS * 0.82, W + jawD, L / 2, W + jawD);
  addJaw(L / 2 + gapS, W, L / 2 + gapS * 0.82, W + jawD, L / 2, W + jawD);
  // Corner 5 (L,W)
  addJaw(L - gapC, W, L - gapC + jawD * 0.72, W + jawD, L, W);
  addJaw(L, W - gapC, L + jawD, W - gapC + jawD * 0.72, L, W);

  // 12 rail jaw knuckle points (cushion corners)
  const pts = [
    [gapC, 0], [L / 2 - gapS, 0], [L / 2 + gapS, 0], [L - gapC, 0],
    [gapC, W], [L / 2 - gapS, W], [L / 2 + gapS, W], [L - gapC, W],
    [0, gapC], [0, W - gapC], [L, gapC], [L, W - gapC],
  ];

  return {
    L,
    W,
    R,
    head_x: HEAD_X,
    foot_x: FOOT_X,
    v_min: V_MIN,
    v_max: V_MAX,
    pow_exp: POW_EXP,
    tip: TIP,
    afk_limit: 3,
    max_shots: 200,
    segs,
    pts,
    pockets,
  };
}

export const POOL_GEO = buildPoolGeo();

// Pre-computed normalized segments for fast physics
const PHYS_SEGS = POOL_GEO.segs.map(([px, py, qx, qy, nx, ny]) => {
  const dx = qx - px;
  const dy = qy - py;
  const len = Math.hypot(dx, dy) || 1;
  return { px, py, qx, qy, dx: dx / len, dy: dy / len, len, nx, ny };
});

export function inPocketCapture(x, y) {
  for (let i = 0; i < POOL_GEO.pockets.length; i++) {
    const [mx, my, ax, ay, hw, dc] = POOL_GEO.pockets[i];
    const dep = ax * (x - mx) + ay * (y - my);
    if (dep >= dc && Math.abs(-ay * (x - mx) + ax * (y - my)) <= hw + 2 * R) {
      return i;
    }
  }
  return -1;
}

export function isPoolPlaceValid(balls, x, y, kitchen = false) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (x < R + 0.002 || x > L - R - 0.002 || y < R + 0.002 || y > W - R - 0.002) return false;
  if (kitchen && x > HEAD_X) return false;
  if (inPocketCapture(x, y) >= 0) return false;
  for (let i = 1; i < 16; i++) {
    const b = balls[i];
    if (b && Math.hypot(x - b[0], y - b[1]) < 2 * R + 0.001) return false;
  }
  return true;
}

export function findSafeCueSpot(balls, kitchen = false) {
  const prefX = kitchen ? HEAD_X * 0.85 : HEAD_X;
  if (isPoolPlaceValid(balls, prefX, W / 2, kitchen)) return [prefX, W / 2];
  for (let r = R * 1.5; r < 0.7; r += R) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const x = prefX + Math.cos(a) * r;
      const y = W / 2 + Math.sin(a) * r;
      if (isPoolPlaceValid(balls, x, y, kitchen)) return [x, y];
    }
  }
  return [HEAD_X * 0.7, W / 2];
}

export function buildPoolRack(rng = Math.random) {
  // Exact 8-Ball triangle rack: 15 balls, 8 in center (row 2 col 1), back corners 1 solid & 1 stripe
  const solids = [1, 2, 3, 4, 5, 6, 7];
  const stripes = [9, 10, 11, 12, 13, 14, 15];
  const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const sShuf = shuffle(solids);
  const tShuf = shuffle(stripes);
  const cornerSolid = sShuf.pop();
  const cornerStripe = tShuf.pop();
  const rest = shuffle([...sShuf, ...tShuf]);

  // 15 slots in triangle (rows 0..4)
  // indices: row0=[0], row1=[1,2], row2=[3,4(8-ball),5], row3=[6,7,8,9], row4=[10(corner),11,12,13,14(corner)]
  const order = new Array(15);
  order[4] = 8;
  const swapCorners = rng() < 0.5;
  order[10] = swapCorners ? cornerStripe : cornerSolid;
  order[14] = swapCorners ? cornerSolid : cornerStripe;
  let ri = 0;
  for (let idx = 0; idx < 15; idx++) {
    if (order[idx] == null) order[idx] = rest[ri++];
  }

  const balls = new Array(16).fill(null);
  balls[0] = [HEAD_X, W / 2];

  const eps = 0.0005;
  const dxStep = 2 * R * Math.cos(Math.PI / 6) + eps;
  const dyStep = 2 * R + eps;
  let slot = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const num = order[slot++];
      const x = FOOT_X + row * dxStep;
      const y = W / 2 + (col - row / 2) * dyStep;
      balls[num] = [Number(x.toFixed(5)), Number(y.toFixed(5))];
    }
  }
  return balls;
}

export function ballGroup(n) {
  if (n >= 1 && n <= 7) return 'solids';
  if (n >= 9 && n <= 15) return 'stripes';
  return null;
}

export function countRemainingGroup(balls, group) {
  let c = 0;
  const lo = group === 'solids' ? 1 : 9;
  const hi = group === 'solids' ? 7 : 15;
  for (let i = lo; i <= hi; i++) if (balls[i]) c++;
  return c;
}

/**
 * Simulate one complete 8-ball shot from `preBalls`, returning:
 * - `balls`: final ball positions (null if potted)
 * - `fr`: 16-element array of segment arrays formatted for `playback.js`
 * - `ev`: sound events `[t*1e4, kind(1=ball,2=rail,3=pot), i, j, speed*100]`
 * - `pots`: potted balls `[t*1e4, ball, pocket]`
 * - `dur`: duration in ms
 * - `firstHit`: first object ball touched by cue ball (null if none)
 * - `railHit`: whether any ball touched a rail after first contact (or on break >= 4 rails)
 * - `breakRailBalls`: count of distinct object balls hitting rail on break
 */
export function simulatePoolShot(preBalls, { angleRad, power, spinX = 0, spinY = 0 }) {
  const q = Math.max(1, Math.min(1000, Math.round(power))) / 1000;
  const v0 = V_MIN + (V_MAX - V_MIN) * Math.pow(q, POW_EXP);
  const sx = Math.max(-1, Math.min(1, spinX / 1000));
  const sy = Math.max(-1, Math.min(1, spinY / 1000));

  const state = preBalls.map((b, i) => {
    if (!b) return null;
    return {
      i,
      x: b[0],
      y: b[1],
      vx: 0,
      vy: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      ax: 0,
      ay: 0,
      alx: 0,
      aly: 0,
      alz: 0,
      sliding: false,
      active: true,
    };
  });

  const cue = state[0];
  if (!cue) {
    return { balls: preBalls, fr: new Array(16).fill(null), ev: [], pots: [], dur: 200, firstHit: null, railHit: false, breakRailBalls: 0 };
  }

  const dx0 = Math.cos(angleRad);
  const dy0 = Math.sin(angleRad);
  cue.vx = dx0 * v0;
  cue.vy = dy0 * v0;
  // Cue tip spin: natural rolling omega is (-vy/R, vx/R); top spin adds forward roll, draw subtracts!
  const rollWx = -cue.vy / R;
  const rollWy = cue.vx / R;
  const spinFactor = 1 + sy * 1.65;
  cue.wx = rollWx * spinFactor;
  cue.wy = rollWy * spinFactor;
  cue.wz = -sx * (v0 / R) * 0.9;

  const fr = Array.from({ length: 16 }, () => []);
  const ev = [];
  const pots = [];

  const computeAccel = (b) => {
    const speed = Math.hypot(b.vx, b.vy);
    const wxy = Math.hypot(b.wx, b.wy);
    // Relative velocity at bottom contact point: u = v + omega x (0,0,-R) = (vx - R*wy, vy + R*wx)
    const ux = b.vx - R * b.wy;
    const uy = b.vy + R * b.wx;
    const uMag = Math.hypot(ux, uy);

    if (speed < STOP_V && uMag < STOP_V && wxy < STOP_W && Math.abs(b.wz) < STOP_W) {
      b.vx = 0; b.vy = 0; b.wx = 0; b.wy = 0; b.wz = 0;
      b.ax = 0; b.ay = 0; b.alx = 0; b.aly = 0; b.alz = 0;
      b.sliding = false;
      return;
    }

    if (uMag > 0.035) {
      // Sliding friction
      const inv = 1 / uMag;
      const aMag = MU_SLIDE * G;
      b.ax = -aMag * ux * inv;
      b.ay = -aMag * uy * inv;
      const alMag = (2.5 * MU_SLIDE * G) / R;
      // torque from contact friction drives omega toward pure rolling
      b.alx = -alMag * uy * inv;
      b.aly = alMag * ux * inv;
      b.sliding = true;
    } else if (speed >= STOP_V) {
      // Pure rolling friction
      b.wx = -b.vy / R;
      b.wy = b.vx / R;
      const inv = 1 / speed;
      const aMag = MU_ROLL * G;
      b.ax = -aMag * b.vx * inv;
      b.ay = -aMag * b.vy * inv;
      b.alx = -b.ay / R;
      b.aly = b.ax / R;
      b.sliding = false;
    } else {
      b.vx = 0; b.vy = 0; b.wx = 0; b.wy = 0;
      b.ax = 0; b.ay = 0; b.alx = 0; b.aly = 0;
      b.sliding = false;
    }

    if (Math.abs(b.wz) > STOP_W) {
      b.alz = -Math.sign(b.wz) * ((5 * MU_SPIN * G) / (2 * R));
    } else {
      b.wz = 0;
      b.alz = 0;
    }
  };

  const pushSeg = (b, t) => {
    computeAccel(b);
    fr[b.i].push([
      Math.round(t * 1e4),
      Math.round(b.x * 1e5),
      Math.round(b.y * 1e5),
      Math.round(b.vx * 1e4),
      Math.round(b.vy * 1e4),
      Math.round(b.ax * 1e4),
      Math.round(b.ay * 1e4),
      Math.round(b.wx * 100),
      Math.round(b.wy * 100),
      Math.round(b.wz * 100),
      Math.round(b.alx * 10),
      Math.round(b.aly * 10),
      Math.round(b.alz * 10),
    ]);
  };

  const lastSegTime = new Float64Array(16).fill(-1);
  const record = (b, t) => {
    pushSeg(b, t);
    lastSegTime[b.i] = t;
  };

  record(cue, 0);

  const DT = 0.004;
  const MAX_T = 13.0;
  let t = 0;
  let firstHit = null;
  let railHit = false;
  const breakRailSet = new Set();

  while (t < MAX_T) {
    let anyMoving = false;
    const dirty = new Set();

    // 1. Advance all moving active balls
    for (let i = 0; i < 16; i++) {
      const b = state[i];
      if (!b || !b.active) continue;
      const wasSliding = b.sliding;
      const sp0 = Math.hypot(b.vx, b.vy);
      if (sp0 < STOP_V && Math.hypot(b.wx, b.wy) < STOP_W && Math.abs(b.wz) < STOP_W) continue;

      anyMoving = true;
      computeAccel(b);

      const nvx = b.vx + b.ax * DT;
      const nvy = b.vy + b.ay * DT;
      // Prevent overshoot past zero during pure rolling deceleration
      if (!b.sliding && nvx * b.vx + nvy * b.vy <= 0) {
        b.x += b.vx * (DT * 0.5);
        b.y += b.vy * (DT * 0.5);
        b.vx = 0; b.vy = 0; b.wx = 0; b.wy = 0; b.wz = 0;
        dirty.add(i);
      } else {
        b.x += b.vx * DT + 0.5 * b.ax * DT * DT;
        b.y += b.vy * DT + 0.5 * b.ay * DT * DT;
        b.vx = nvx;
        b.vy = nvy;
        b.wx += b.alx * DT;
        b.wy += b.aly * DT;
        const nwz = b.wz + b.alz * DT;
        b.wz = nwz * b.wz <= 0 ? 0 : nwz;

        computeAccel(b);
        // If slide->roll transition occurred OR 0.14s elapsed while sliding (curved draw/follow path), emit fresh segment!
        if (wasSliding !== b.sliding || (b.sliding && t - lastSegTime[i] >= 0.07)) {
          dirty.add(i);
        }
      }
    }

    if (!anyMoving) break;
    t += DT;

    // 2. Pocket captures
    for (let i = 0; i < 16; i++) {
      const b = state[i];
      if (!b || !b.active) continue;
      const pk = inPocketCapture(b.x, b.y);
      if (pk >= 0) {
        const spd = Math.hypot(b.vx, b.vy);
        pots.push([Math.round(t * 1e4), i, pk]);
        ev.push([Math.round(t * 1e4), 3, i, pk, Math.round(spd * 100)]);
        b.active = false;
        b.vx = 0; b.vy = 0; b.wx = 0; b.wy = 0; b.wz = 0;
        dirty.add(i);
      }
    }

    // 3. Ball-Ball elastic collisions
    const minDist = 2 * R;
    for (let i = 0; i < 16; i++) {
      const a = state[i];
      if (!a || !a.active) continue;
      for (let j = i + 1; j < 16; j++) {
        const b = state[j];
        if (!b || !b.active) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= minDist || dist < 1e-9) continue;

        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        a.x -= nx * (overlap * 0.502);
        a.y -= ny * (overlap * 0.502);
        b.x += nx * (overlap * 0.502);
        b.y += ny * (overlap * 0.502);

        const rvx = a.vx - b.vx;
        const rvy = a.vy - b.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn <= 0) continue;

        const imp = ((1 + REST_BALL) * vn) / 2;
        a.vx -= imp * nx;
        a.vy -= imp * ny;
        b.vx += imp * nx;
        b.vy += imp * ny;

        if (firstHit === null && (i === 0 || j === 0)) {
          firstHit = i === 0 ? j : i;
        }
        ev.push([Math.round(t * 1e4), 1, i, j, Math.round(vn * 100)]);
        dirty.add(i);
        dirty.add(j);
      }
    }

    // 4. Cushion segment & jaw knuckle collisions
    for (let i = 0; i < 16; i++) {
      const b = state[i];
      if (!b || !b.active) continue;
      if (inPocketCapture(b.x, b.y) >= 0) continue;

      let hitRailThisTick = false;
      for (let sIdx = 0; sIdx < PHYS_SEGS.length; sIdx++) {
        const sg = PHYS_SEGS[sIdx];
        const u = (b.x - sg.px) * sg.dx + (b.y - sg.py) * sg.dy;
        if (u < 0 || u > sg.len) continue;
        const d = (b.x - sg.px) * sg.nx + (b.y - sg.py) * sg.ny;
        if (d < R && d > -R * 0.8) {
          const vn = b.vx * sg.nx + b.vy * sg.ny;
          b.x += sg.nx * (R - d + 1e-4);
          b.y += sg.ny * (R - d + 1e-4);
          if (vn < 0) {
            const impactSpd = -vn;
            // Tangent direction along cushion
            const tx = sg.dx;
            const ty = sg.dy;
            const vt = b.vx * tx + b.vy * ty;
            // Side english deflection on cushion rebound
            const englishBoost = -b.wz * R * 0.16;
            const newVn = impactSpd * REST_RAIL;
            const newVt = vt * 0.96 + englishBoost;
            b.vx = sg.nx * newVn + tx * newVt;
            b.vy = sg.ny * newVn + ty * newVt;
            b.wz *= 0.65;
            ev.push([Math.round(t * 1e4), 2, i, sIdx, Math.round(impactSpd * 100)]);
            hitRailThisTick = true;
            dirty.add(i);
          }
        }
      }

      // Jaw knuckles
      for (let pIdx = 0; pIdx < POOL_GEO.pts.length; pIdx++) {
        const [kx, ky] = POOL_GEO.pts[pIdx];
        const dx = b.x - kx;
        const dy = b.y - ky;
        const dist = Math.hypot(dx, dy);
        if (dist < R && dist > 1e-9) {
          const nx = dx / dist;
          const ny = dy / dist;
          b.x = kx + nx * (R + 1e-4);
          b.y = ky + ny * (R + 1e-4);
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            const impactSpd = -vn;
            b.vx -= (1 + REST_RAIL) * vn * nx;
            b.vy -= (1 + REST_RAIL) * vn * ny;
            ev.push([Math.round(t * 1e4), 2, i, 20 + pIdx, Math.round(impactSpd * 100)]);
            hitRailThisTick = true;
            dirty.add(i);
          }
        }
      }

      if (hitRailThisTick) {
        if (firstHit !== null) railHit = true;
        if (i > 0) breakRailSet.add(i);
      }
    }

    // Emit recorded segments for any ball whose state changed
    for (const idx of dirty) {
      const b = state[idx];
      if (!b) continue;
      record(b, t);
    }
  }

  // Ensure every moving ball ends cleanly at rest at final time
  const finalBalls = new Array(16).fill(null);
  for (let i = 0; i < 16; i++) {
    const b = state[i];
    if (!b || !b.active) {
      finalBalls[i] = null;
    } else {
      b.vx = 0; b.vy = 0; b.wx = 0; b.wy = 0; b.wz = 0;
      if (fr[i].length > 0) record(b, t);
      finalBalls[i] = [Number(b.x.toFixed(5)), Number(b.y.toFixed(5))];
    }
  }

  return {
    balls: finalBalls,
    fr: fr.map((segs) => (segs.length ? segs : null)),
    ev,
    pots,
    dur: Math.max(350, Math.round(t * 1000)),
    firstHit,
    railHit,
    breakRailBalls: breakRailSet.size,
  };
}

/**
 * Intelligent Bot shot solver (ONLY used when a player explicitly chose Play vs Bot / Call Bot)
 */
export function computeBotPoolShot(st, botSide) {
  const balls = st.balls;
  let cue = balls[0];
  let cuePlacement = null;

  if (st.bih) {
    const kitchen = st.bih === 'kitchen';
    const spot = findSafeCueSpot(balls, kitchen);
    cue = spot;
    cuePlacement = spot;
  }

  // On break: smash straight into the head ball with slight angle variance
  if (st.phase === 'break') {
    const headBall = balls[1] || [FOOT_X, W / 2];
    const baseAngle = Math.atan2(headBall[1] - cue[1], headBall[0] - cue[0]);
    return {
      angleRad: baseAngle + (Math.random() - 0.5) * 0.025,
      power: Math.round(880 + Math.random() * 100),
      spinX: 0,
      spinY: 180,
      cuePlacement,
      pocket: null,
    };
  }

  // Determine legal target balls for bot
  const on8 = Boolean(st.on8?.[botSide]);
  const myGroup = st.groups ? st.groups[botSide] : null;
  const targets = [];
  for (let i = 1; i < 16; i++) {
    if (!balls[i]) continue;
    if (on8) {
      if (i === 8) targets.push(i);
    } else if (!myGroup) {
      if (i !== 8) targets.push(i);
    } else if (ballGroup(i) === myGroup) {
      targets.push(i);
    }
  }

  const pathClear = (ax, ay, bx, by, skipA, skipB) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    for (let i = 1; i < 16; i++) {
      if (i === skipA || i === skipB || !balls[i]) continue;
      const fx = balls[i][0] - ax;
      const fy = balls[i][1] - ay;
      const proj = fx * ux + fy * uy;
      if (proj > 0 && proj < len) {
        const perp = Math.abs(fx * uy - fy * ux);
        if (perp < 2.02 * R) return false;
      }
    }
    return true;
  };

  let bestShot = null;
  let bestScore = -Infinity;

  for (const tNum of targets) {
    const tb = balls[tNum];
    for (let pk = 0; pk < POOL_GEO.pockets.length; pk++) {
      const [mx, my, ax, ay] = POOL_GEO.pockets[pk];
      const aimPx = mx + ax * 0.012;
      const aimPy = my + ay * 0.012;
      const toPx = aimPx - tb[0];
      const toPy = aimPy - tb[1];
      const distP = Math.hypot(toPx, toPy) || 1;
      const ux = toPx / distP;
      const uy = toPy / distP;

      // Ghost ball center
      const gx = tb[0] - ux * (2 * R);
      const gy = tb[1] - uy * (2 * R);
      if (gx < R || gx > L - R || gy < R || gy > W - R) continue;

      const toGx = gx - cue[0];
      const toGy = gy - cue[1];
      const distC = Math.hypot(toGx, toGy) || 1;
      const cx = toGx / distC;
      const cy = toGy / distC;

      const cutCos = cx * ux + cy * uy;
      if (cutCos < 0.32) continue; // too thin

      const clearCue = pathClear(cue[0], cue[1], gx, gy, 0, tNum);
      const clearObj = pathClear(tb[0], tb[1], aimPx, aimPy, 0, tNum);
      if (!clearCue || !clearObj) continue;

      const score = cutCos * 120 - distP * 24 - distC * 16;
      if (score > bestScore) {
        bestScore = score;
        const pwr = Math.max(360, Math.min(820, Math.round(350 + (distC + distP) * 210 / Math.max(0.45, cutCos))));
        // Slight natural human error (~0.4 deg) so bot is fun and fair to beat
        const jitter = (Math.random() - 0.5) * 0.014;
        bestShot = {
          angleRad: Math.atan2(toGy, toGx) + jitter,
          power: pwr,
          spinX: 0,
          spinY: 0,
          cuePlacement,
          pocket: on8 ? pk : null,
        };
      }
    }
  }

  if (bestShot) return bestShot;

  // Fallback: hit closest legal ball cleanly
  const fallbackTarget = targets[0] ? balls[targets[0]] : [FOOT_X, W / 2];
  return {
    angleRad: Math.atan2(fallbackTarget[1] - cue[1], fallbackTarget[0] - cue[0]),
    power: 560,
    spinX: 0,
    spinY: 0,
    cuePlacement,
    pocket: on8 ? 0 : null,
  };
}
