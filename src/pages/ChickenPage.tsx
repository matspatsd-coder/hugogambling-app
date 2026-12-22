import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound } from '../utils/sound';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';

type ChickenRisk = 'easy' | 'medium' | 'hard' | 'expert';

const CHICKEN_LANES: Record<ChickenRisk, number> = { easy: 19, medium: 17, hard: 15, expert: 10 };
const CHICKEN_MAX_MULT: Record<ChickenRisk, number> = {
  easy: 19.6,
  medium: 1117.2,
  hard: 15193.92,
  expert: 181060.88,
};

const RISK_META: Record<
  ChickenRisk,
  { label: string; tag: string; colorClass: string; maxStr: string }
> = {
  easy: { label: 'EASY', tag: '19 LANES', colorClass: 'risk-easy', maxStr: '19.6x' },
  medium: { label: 'MEDIUM', tag: '17 LANES', colorClass: 'risk-medium', maxStr: '1,117x' },
  hard: { label: 'HARD', tag: '15 LANES', colorClass: 'risk-hard', maxStr: '15,194x' },
  expert: { label: 'EXPERT', tag: '10 LANES', colorClass: 'risk-expert', maxStr: '181,061x' },
};

function getChickenMultipliers(risk: ChickenRisk): number[] {
  const count = CHICKEN_LANES[risk];
  const step = Math.pow(CHICKEN_MAX_MULT[risk], 1 / count);
  const arr = [100];
  for (let i = 1; i <= count; i++) arr.push(Math.round(100 * Math.pow(step, i)));
  return arr;
}

function fmtMult(m: number): string {
  if (m >= 1000) return `${Math.round(m).toLocaleString()}x`;
  if (m >= 100) return `${Math.round(m)}x`;
  return `${m.toFixed(2)}x`;
}

// Upgraded Widescreen Cinematic Canvas Geometry & Spritesheet Constants
const FRAME_W = 895;
const FRAME_H = 783;
const SHEETS = {
  idle: { cols: 5, count: 25, frameMs: 80 },
  jump: { cols: 5, count: 15, frameMs: 24 },
  die: { cols: 5, count: 10, frameMs: 28 },
};
const CHICKEN_DRAW_W = 166;
const CHICKEN_DRAW_H = CHICKEN_DRAW_W * (FRAME_H / FRAME_W);
const CRASH_DUR_MS = 1100;
const LANE_STEP = 114;
const LANE_HEIGHT = 430;

function imgReady(img: HTMLImageElement | null | undefined): img is HTMLImageElement {
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export const ChickenPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [betStr, setBetStr] = useState('1,000');
  const [risk, setRisk] = useState<ChickenRisk>('easy');
  const [game, setGame] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [winPopup, setWinPopup] = useState<{ mult: number; payout: number; kicker: string } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const roadmapRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<{
    risk: ChickenRisk;
    lanesCount: number;
    multipliers: number[];
    step: number;
    gameState: 'idle' | 'playing' | 'crashed' | 'won';
  }>({
    risk: 'easy',
    lanesCount: 19,
    multipliers: getChickenMultipliers('easy'),
    step: 0,
    gameState: 'idle',
  });

  // Restore active run on load
  useEffect(() => {
    if (!user) return;
    apiFetch('/api/chicken/active')
      .then((d) => {
        if (d.game && d.game.state === 'created') {
          setGame(d.game);
          setRisk(d.game.risk);
        }
      })
      .catch(() => {});
  }, [user, apiFetch]);

  const isActive = Boolean(game && game.state === 'created');
  const activeRisk: ChickenRisk = isActive ? game.risk : risk;
  const multTable = useMemo(() => getChickenMultipliers(activeRisk), [activeRisk]);
  const totalLanes = CHICKEN_LANES[activeRisk];
  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const curStep = game?.step || 0;
  const safeStepsCleared = game?.crashed ? Math.max(0, curStep - 1) : curStep;

  // Sync React game state into the 60fps Canvas ref
  useEffect(() => {
    const mode: 'idle' | 'playing' | 'crashed' | 'won' = !game
      ? 'idle'
      : game.state === 'created'
        ? 'playing'
        : game.crashed
          ? 'crashed'
          : 'won';
    stateRef.current = {
      risk: activeRisk,
      lanesCount: totalLanes,
      multipliers: multTable,
      step: safeStepsCleared,
      gameState: mode,
    };
  }, [game, activeRisk, totalLanes, multTable, safeStepsCleared]);

  // Auto-scroll bottom roadmap strip to keep the next lane centered
  useEffect(() => {
    const strip = roadmapRef.current;
    if (!strip) return;
    const activeChip = strip.querySelector('.ck-road-chip.is-next, .ck-road-chip.is-crash') as HTMLElement | null;
    if (activeChip) {
      const targetLeft = activeChip.offsetLeft - strip.clientWidth / 2 + activeChip.clientWidth / 2;
      strip.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  }, [safeStepsCleared, activeRisk, game?.crashed]);

  // Complete 60fps HTML5 2D Canvas Highway Engine (upgraded to 430px tall cinema highway!)
  useEffect(() => {
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (!canvas || !viewport) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const loadImg = (src: string) => {
      const im = new Image();
      im.src = src;
      return im;
    };

    const sheets = {
      idle: loadImg('/assets/dp/chicken/idle.webp'),
      jump: loadImg('/assets/dp/chicken/jump.webp'),
      die: loadImg('/assets/dp/chicken/die.webp'),
    };
    const cars = Array.from({ length: 56 }, (_, idx) => loadImg(`/assets/dp/chicken/cars/car${idx + 1}.webp`));

    let chickenX = stateRef.current.step * LANE_STEP;
    let lastStep = stateRef.current.step;
    let lastLanesCount = stateRef.current.lanesCount;
    let jumpStartedAt: number | null = null;
    let crashStartedAt: number | null = null;
    let crashStep: number | null = null;
    let touchdownAt: number | null = null;
    let hazardImg: HTMLImageElement | null = null;
    let lastFrameTime = 0;
    const passedMarkerTimes: Record<number, number> = {};

    let canvasW = (lastLanesCount + 1) * LANE_STEP;
    const canvasH = LANE_HEIGHT;
    const GUARD_H = 18;

    const rebuildSize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvasW = (stateRef.current.lanesCount + 1) * LANE_STEP;
      canvas.style.width = `${canvasW}px`;
      canvas.style.height = `${canvasH}px`;
      canvas.width = Math.round(canvasW * dpr);
      canvas.height = Math.round(canvasH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    rebuildSize();
    window.addEventListener('resize', rebuildSize);

    const laneCenterX = (laneIdx: number) => (laneIdx + 1) * LANE_STEP + LANE_STEP / 2;
    const chickenBaseY = () => 0.67 * canvasH + 28;
    const chickenHitY = () => chickenBaseY() - 0.72 * CHICKEN_DRAW_H;

    type CarObj = { lane: number; img: HTMLImageElement | null; duration: number; startedAt: number; progress: number };
    const traffic: CarObj[] = [];

    const pickTrafficLane = (taken: number[]) => {
      const choices: number[] = [];
      for (let i = stateRef.current.step + 1; i < stateRef.current.lanesCount; i++) {
        if (!taken.includes(i)) choices.push(i);
      }
      return choices.length ? choices[Math.floor(Math.random() * choices.length)] : -1;
    };

    const spawnCar = (now: number, randomOffset: boolean): CarObj => {
      const taken = traffic.map((c) => c.lane);
      const lane = pickTrafficLane(taken);
      const dur = lane === -1 ? 500 : 900 + Math.random() * 720;
      return {
        lane,
        img: cars[Math.floor(Math.random() * cars.length)] || null,
        duration: dur,
        startedAt: now - (randomOffset && lane !== -1 ? Math.random() * dur : 0),
        progress: 0,
      };
    };

    const nowInit = performance.now();
    for (let i = 0; i < 5; i++) traffic.push(spawnCar(nowInit, true));

    // HugoGambling Purple-Gold Lane Pad Palette
    const PAD_STYLES = {
      future: { fill: 'rgba(26, 21, 56, 0.88)', stroke: 'rgba(134, 111, 234, 0.34)', text: '#d8d2fc' },
      next: { fill: 'rgba(252, 163, 30, 0.22)', stroke: 'rgba(252, 163, 30, 0.96)', text: '#ffda88' },
      passed: { fill: 'rgba(89, 232, 120, 0.24)', stroke: 'rgba(89, 232, 120, 0.72)', text: '#ffffff' },
      crash: { fill: 'rgba(255, 81, 65, 0.28)', stroke: 'rgba(255, 81, 65, 0.94)', text: '#ff968d' },
    };

    let rafId = 0;
    const render = (now: number) => {
      const st = stateRef.current;
      if (st.lanesCount !== lastLanesCount) {
        lastLanesCount = st.lanesCount;
        rebuildSize();
      }
      if (st.step !== lastStep) {
        if (st.step > lastStep) {
          jumpStartedAt = now;
          for (let i = lastStep; i < st.step; i++) passedMarkerTimes[i] = now;
        } else {
          Object.keys(passedMarkerTimes).forEach((k) => delete passedMarkerTimes[Number(k)]);
        }
        lastStep = st.step;
      }

      if (st.gameState === 'crashed' && crashStartedAt === null) {
        crashStartedAt = now;
        crashStep = st.step;
        jumpStartedAt = now;
        hazardImg = cars[Math.floor(Math.random() * cars.length)] || null;
        touchdownAt = now + CRASH_DUR_MS * Math.min(1, Math.max(0, chickenHitY() / canvasH));
      } else if (st.gameState !== 'crashed') {
        crashStartedAt = null;
        crashStep = null;
        hazardImg = null;
        touchdownAt = null;
      }

      const targetStep = st.gameState === 'crashed' ? st.step + 1 : st.step;
      const targetX = targetStep * LANE_STEP;
      const dt = lastFrameTime ? Math.min(0.05, (now - lastFrameTime) / 1000) : 0;
      lastFrameTime = now;
      chickenX += (targetX - chickenX) * (1 - Math.exp(-12 * dt));

      // Smooth camera follow
      const vpW = viewport.clientWidth;
      if (vpW >= canvasW) {
        viewport.scrollLeft = 0;
      } else {
        const desired = chickenX + LANE_STEP / 2 - 0.32 * vpW;
        viewport.scrollLeft = Math.max(0, Math.min(desired, canvasW - vpW));
      }

      // Draw HugoGambling Cosmic Highway Asphalt with rich depth gradient
      ctx.clearRect(0, 0, canvasW, canvasH);
      const roadGrad = ctx.createLinearGradient(0, 0, 0, canvasH);
      roadGrad.addColorStop(0, '#161230');
      roadGrad.addColorStop(0.5, '#1e1840');
      roadGrad.addColorStop(1, '#15112c');
      ctx.fillStyle = roadGrad;
      ctx.fillRect(0, 0, canvasW, canvasH);

      // Top & Bottom Highway Shoulders / Guardrails
      ctx.fillStyle = '#251f4d';
      ctx.fillRect(0, 0, canvasW, GUARD_H);
      ctx.fillRect(0, canvasH - GUARD_H, canvasW, GUARD_H);
      ctx.fillStyle = 'rgba(252, 163, 30, 0.35)';
      ctx.fillRect(0, GUARD_H - 2, canvasW, 2);
      ctx.fillRect(0, canvasH - GUARD_H, canvasW, 2);

      // Start Sidewalk Curb
      const curbGrad = ctx.createLinearGradient(0, 0, LANE_STEP, 0);
      curbGrad.addColorStop(0, '#2e2760');
      curbGrad.addColorStop(1, '#251f4d');
      ctx.fillStyle = curbGrad;
      ctx.fillRect(0, 0, LANE_STEP, canvasH);
      ctx.fillStyle = 'rgba(252, 163, 30, 0.65)';
      ctx.fillRect(LANE_STEP - 5, 0, 5, canvasH);

      // Subtle "START" stencil on curb
      ctx.save();
      ctx.fillStyle = 'rgba(173, 163, 239, 0.22)';
      ctx.font = '900 13px Rubik, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('START', LANE_STEP / 2, GUARD_H + 26);
      ctx.restore();

      // Update traffic
      for (let i = 0; i < traffic.length; i++) {
        const car = traffic[i];
        let prog = (now - car.startedAt) / car.duration;
        if (prog >= 1 || car.lane >= st.lanesCount || car.lane <= st.step) {
          traffic[i] = spawnCar(now, false);
          prog = 0;
        }
        traffic[i].progress = prog;
      }

      // Draw each lane
      for (let laneIdx = 0; laneIdx < st.lanesCount; laneIdx++) {
        const cx = laneCenterX(laneIdx);
        const leftEdge = (laneIdx + 1) * LANE_STEP;
        const isPassed = laneIdx < st.step;
        const isCrashLane = st.gameState === 'crashed' && laneIdx === crashStep;
        const isFinish = laneIdx === st.lanesCount - 1;

        // Subtle alternating asphalt strip shading
        if (laneIdx % 2 === 1 && !isFinish) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
          ctx.fillRect(leftEdge, GUARD_H, LANE_STEP, canvasH - GUARD_H * 2);
        }

        // Checkered finish strip
        if (isFinish) {
          const sq = LANE_STEP / 4;
          const rowsN = Math.ceil((canvasH - GUARD_H * 2) / sq);
          for (let r = 0; r < rowsN; r++) {
            for (let c = 0; c < 4; c++) {
              ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(255,255,255,0.84)' : '#1d173d';
              ctx.fillRect(leftEdge + c * sq, GUARD_H + r * sq, sq, sq);
            }
          }
        }

        // Dashed lane divider
        const dash = (canvasH - GUARD_H * 2) / 11;
        ctx.save();
        ctx.strokeStyle = 'rgba(173, 163, 239, 0.24)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.setLineDash([dash, dash]);
        ctx.lineDashOffset = dash / 2;
        ctx.beginPath();
        ctx.moveTo(leftEdge, GUARD_H + 4);
        ctx.lineTo(leftEdge, canvasH - GUARD_H - 4);
        ctx.stroke();
        ctx.restore();

        // Top subtle lane number stencil
        ctx.save();
        ctx.fillStyle = isPassed
          ? 'rgba(89, 232, 120, 0.6)'
          : laneIdx === st.step
            ? 'rgba(252, 163, 30, 0.85)'
            : 'rgba(173, 163, 239, 0.26)';
        ctx.font = '800 11px Rubik, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(isFinish ? 'FINISH' : `LANE ${laneIdx + 1}`, cx, GUARD_H + 22);
        ctx.restore();

        // Multiplier pad
        const isNext = laneIdx === st.step && (st.gameState === 'playing' || st.gameState === 'idle');
        const kind = isCrashLane ? 'crash' : isPassed ? 'passed' : isNext ? 'next' : 'future';
        const style = PAD_STYLES[kind];
        const padW = Math.round(0.8 * LANE_STEP);
        const padH = 52;
        const px = cx - padW / 2;
        const py = 0.67 * canvasH - padH / 2;

        ctx.save();
        if (isFinish) {
          roundRectPath(ctx, px, py, padW, padH, 11);
          ctx.fillStyle = '#181333';
          ctx.fill();
        }
        roundRectPath(ctx, px, py + 4, padW, padH, 11);
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.fill();
        roundRectPath(ctx, px, py, padW, padH, 11);
        ctx.fillStyle = style.fill;
        ctx.fill();
        if (kind === 'next') {
          const pulse = 0.5 + 0.5 * Math.sin(now / 280);
          ctx.shadowColor = `rgba(252, 163, 30, ${0.45 + 0.45 * pulse})`;
          ctx.shadowBlur = 14 + 12 * pulse;
        }
        ctx.lineWidth = 2;
        ctx.strokeStyle = style.stroke;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = style.text;
        ctx.font = '800 15px Rubik, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const mVal = (st.multipliers[laneIdx + 1] || 100) / 100;
        const label = fmtMult(mVal);
        ctx.fillText(label, cx, 0.67 * canvasH + 1);
        ctx.restore();

        // Blinking gold-black construction barrier on passed lanes
        if (isPassed && !isCrashLane) {
          const t0 = passedMarkerTimes[laneIdx];
          const prog = t0 ? Math.min(1, (now - t0) / 380) : 1;
          const yOff = 34 * (1 - easeOutBack(prog));
          const alpha = Math.min(1, prog / 0.4);
          const bw = Math.round(0.76 * LANE_STEP);
          const bh = 25;
          const legH = 22;
          const bx = cx - bw / 2;
          const by = 0.34 * canvasH - bh / 2 + yOff;

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = 'rgba(0,0,0,0.38)';
          ctx.beginPath();
          ctx.ellipse(cx, 0.34 * canvasH + bh / 2 + legH + 3, 0.45 * bw, 5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#403874';
          roundRectPath(ctx, bx + 9, by + bh - 2, 7, legH + 2, 2);
          ctx.fill();
          roundRectPath(ctx, bx + bw - 16, by + bh - 2, 7, legH + 2, 2);
          ctx.fill();

          roundRectPath(ctx, bx, by, bw, bh, 5);
          ctx.save();
          ctx.clip();
          ctx.fillStyle = '#1b1638';
          ctx.fillRect(bx, by, bw, bh);
          ctx.fillStyle = '#fca31e';
          for (let sx = bx - bh; sx < bx + bw + bh; sx += 18) {
            ctx.beginPath();
            ctx.moveTo(sx, by + bh);
            ctx.lineTo(sx + 9, by + bh);
            ctx.lineTo(sx + 9 + bh, by);
            ctx.lineTo(sx + bh, by);
            ctx.closePath();
            ctx.fill();
          }
          ctx.fillStyle = 'rgba(255,255,255,0.2)';
          ctx.fillRect(bx, by, bw, 3);
          ctx.restore();

          roundRectPath(ctx, bx, by, bw, bh, 5);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(0,0,0,0.55)';
          ctx.stroke();

          // Blinking warning beacon
          const glow = 0.55 + 0.45 * Math.sin(now / 240 + cx);
          ctx.shadowColor = `rgba(252, 163, 30, ${glow})`;
          ctx.shadowBlur = 14;
          ctx.fillStyle = `rgba(255, 214, 110, ${0.65 + 0.35 * glow})`;
          ctx.beginPath();
          ctx.arc(cx, by - 6, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Draw ambient passing traffic cars for this lane + soft headlight beam
        for (const car of traffic) {
          if (car.lane !== laneIdx) continue;
          if (st.gameState === 'crashed' && car.lane === crashStep) continue;
          if (imgReady(car.img)) {
            const cw = 0.72 * LANE_STEP;
            const ch = cw * (car.img.naturalHeight / car.img.naturalWidth);
            const cy = -ch + (canvasH + ch) * car.progress;

            // Subtle amber headlight glow below front bumper
            ctx.save();
            const beam = ctx.createRadialGradient(cx, cy + ch, 4, cx, cy + ch + 28, cw * 0.65);
            beam.addColorStop(0, 'rgba(255, 224, 140, 0.22)');
            beam.addColorStop(1, 'rgba(255, 224, 140, 0)');
            ctx.fillStyle = beam;
            ctx.fillRect(cx - cw * 0.7, cy + ch - 4, cw * 1.4, 62);
            ctx.restore();

            ctx.drawImage(car.img, cx - cw / 2, cy, cw, ch);
          }
        }
      }

      // Draw Chicken Spritesheet (idle / jump / die)
      const chCenterX = chickenX + LANE_STEP / 2;
      const chBaseY = chickenBaseY();
      let animName: 'idle' | 'jump' | 'die' = 'idle';
      let animElapsed = now;
      let loop = true;
      if (st.gameState === 'crashed' && touchdownAt !== null && now >= touchdownAt) {
        animName = 'die';
        animElapsed = now - touchdownAt;
        loop = false;
      } else if (jumpStartedAt !== null && now - jumpStartedAt < SHEETS.jump.count * SHEETS.jump.frameMs) {
        animName = 'jump';
        animElapsed = now - jumpStartedAt;
        loop = false;
      }
      const meta = SHEETS[animName];
      const sheetImg = sheets[animName];
      if (imgReady(sheetImg)) {
        let fIdx = Math.floor(animElapsed / meta.frameMs);
        fIdx = loop ? fIdx % meta.count : Math.min(fIdx, meta.count - 1);
        const col = fIdx % meta.cols;
        const row = Math.floor(fIdx / meta.cols);
        ctx.save();
        ctx.translate(chCenterX, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(
          sheetImg,
          col * FRAME_W,
          row * FRAME_H,
          FRAME_W,
          FRAME_H,
          -CHICKEN_DRAW_W / 2,
          chBaseY - CHICKEN_DRAW_H,
          CHICKEN_DRAW_W,
          CHICKEN_DRAW_H
        );
        ctx.restore();
      }

      // Draw Lethal Hazard Car on Crash
      if (st.gameState === 'crashed' && crashStep !== null) {
        const hx = laneCenterX(crashStep);
        const elapsed = crashStartedAt !== null ? now - crashStartedAt : CRASH_DUR_MS;
        const hw = 0.86 * LANE_STEP;
        const hh = imgReady(hazardImg) ? hw * (hazardImg.naturalHeight / hazardImg.naturalWidth) : 104;
        const d = Math.min(1, elapsed / CRASH_DUR_MS);
        const hy = -hh + (canvasH + hh) * d;
        ctx.save();
        ctx.globalAlpha = Math.min(1, elapsed / 180);
        if (imgReady(hazardImg)) {
          ctx.drawImage(hazardImg, hx - hw / 2, hy, hw, hh);
        }
        ctx.restore();
      }

      canvas.style.cursor = st.gameState === 'playing' ? 'pointer' : 'default';
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', rebuildSize);
    };
  }, []);

  const startRun = useCallback(async () => {
    if (!user) return setAuthModalOpen(true);
    if (betAmount < 1) return toast('Enter a valid bet amount.', 'error');
    if (busy) return;
    setBusy(true);
    setWinPopup(null);
    try {
      const d = await apiFetch('/api/chicken/start', {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount, risk }),
      });
      setGame(d.game);
      setBalanceLocal(d.balance);
      playSound('click', 0.45);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }, [user, betAmount, risk, busy, apiFetch, setBalanceLocal, setAuthModalOpen, toast]);

  const crossNextLane = useCallback(async () => {
    if (!isActive || busy) return;
    setBusy(true);
    try {
      const d = await apiFetch('/api/chicken/step', { method: 'POST' });
      setGame(d.game);
      setBalanceLocal(d.balance);
      if (d.hit) {
        // Exact 550ms delay synchronized with car impact on canvas!
        window.setTimeout(() => playSound('dp_chicken_hit', 0.85), 550);
      } else {
        playSound('dp_success', 0.65);
        if (d.completed) {
          playSound('dp_cash', 0.85);
          setWinPopup({ mult: d.game.currentMulti, payout: d.game.payout, kicker: 'MADE IT ACROSS!' });
        }
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }, [isActive, busy, apiFetch, setBalanceLocal, toast]);

  const cashoutRun = useCallback(async () => {
    if (!isActive || !game || game.step < 1 || busy) return;
    setBusy(true);
    try {
      const d = await apiFetch('/api/chicken/cashout', { method: 'POST' });
      setGame(d.game);
      setBalanceLocal(d.balance);
      playSound('dp_cash', 0.8);
      setWinPopup({ mult: d.multiplier, payout: d.payout, kicker: 'CASHED OUT!' });
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }, [isActive, game, busy, apiFetch, setBalanceLocal, toast]);

  // Keyboard Controls: SPACE / ArrowRight to Start or Cross Next Lane, C to Cash Out
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' || e.code === 'ArrowRight') {
        e.preventDefault();
        if (isActive) void crossNextLane();
        else void startRun();
      } else if (e.key === 'c' || e.key === 'C') {
        if (isActive && curStep >= 1) {
          e.preventDefault();
          void cashoutRun();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, curStep, crossNextLane, startRun, cashoutRun]);

  const curMult = (multTable[safeStepsCleared] || 100) / 100;
  const nextMult = (multTable[Math.min(totalLanes, safeStepsCleared + 1)] || multTable[totalLanes]) / 100;
  const stepFactor = Math.pow(CHICKEN_MAX_MULT[activeRisk], 1 / totalLanes);
  const nextStepSurvivePct = (safeStepsCleared === 0 ? 0.95 / stepFactor : 1 / stepFactor) * 100;
  const progressPct = Math.min(100, (safeStepsCleared / totalLanes) * 100);
  const liveProfit = isActive && curStep > 0 ? Math.max(0, game.payout - game.amount) : 0;

  return (
    <div className="xg-page ck-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/chicken.svg" width={26} height={26} alt="" />
          <h1>CHICKEN</h1>
          <span className="xg-rtp-pill">
            95% RTP · {totalLanes} LANES · MAX {RISK_META[activeRisk].maxStr}
          </span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      <div className="xg-layout ck-layout">
        {/* Redesigned Flagship Left BET INTERFACE (HugoGambling Mines-grade Architecture) */}
        <div className="ck-controls">
          <div className="ck-panel-header">
            <div className="ck-panel-header-title">
              <img src="/assets/icons/chicken.svg" width={16} height={16} alt="" />
              <span>BET INTERFACE</span>
            </div>
            <span className="ck-rtp-tag">95% RTP</span>
          </div>

          <div className="ck-panel-body">
            {/* Bet Amount Module */}
            <div className="ck-input-card">
              <div className="ck-input-head">
                <span>BET AMOUNT</span>
                <span className="gold">{user ? formatGems(user.balance) : '0'} GEMS</span>
              </div>
              <div className="ck-input-box">
                <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
                <input
                  value={betStr}
                  disabled={isActive}
                  onChange={(e) => setBetStr(e.target.value)}
                  onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 1000))}
                />
                <button
                  type="button"
                  className="bevel-light ck-mod-btn"
                  disabled={isActive}
                  onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, Math.floor(betAmount / 2))))}
                >
                  1/2
                </button>
                <button
                  type="button"
                  className="bevel-light ck-mod-btn"
                  disabled={isActive}
                  onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, betAmount * 2)))}
                >
                  2X
                </button>
                <button
                  type="button"
                  className="bevel-light ck-mod-btn"
                  disabled={isActive}
                  onClick={() => user && setBetStr(formatGemsInputDisplay(Math.floor(user.balance)))}
                >
                  MAX
                </button>
              </div>
            </div>

            {/* 4 Color-Coded Tactical Difficulty Cards */}
            <div className="ck-section">
              <div className="ck-section-label">
                <span>HIGHWAY DIFFICULTY</span>
                <span className="ck-section-val">{totalLanes} LANES</span>
              </div>
              <div className="ck-diff-grid">
                {(['easy', 'medium', 'hard', 'expert'] as ChickenRisk[]).map((r) => {
                  const meta = RISK_META[r];
                  const selected = activeRisk === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      disabled={isActive}
                      className={`ck-diff-card ${meta.colorClass} ${selected ? 'active' : ''}`}
                      onClick={() => {
                        setRisk(r);
                        setGame(null);
                        setWinPopup(null);
                        playSound('click', 0.35);
                      }}
                    >
                      <div className="ck-diff-top">
                        <strong>{meta.label}</strong>
                        <span className="ck-diff-lanes">{meta.tag}</span>
                      </div>
                      <div className="ck-diff-max">UP TO {meta.maxStr}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Golden-Beveled Live Crossing Telemetry Card */}
            <div className="ck-telemetry mn-gold-bg">
              <div className="ck-tele-progress">
                <div className="ck-tele-prog-head">
                  <span>CROSSING PROGRESS</span>
                  <strong>
                    {safeStepsCleared} / {totalLanes} LANES
                  </strong>
                </div>
                <div className="ck-tele-bar">
                  <i style={{ width: `${progressPct.toFixed(1)}%` }} />
                </div>
              </div>

              <div className="ck-tele-grid">
                <div className="ck-tele-cell">
                  <span>NEXT LANE</span>
                  <strong className="gold">{fmtMult(nextMult)}</strong>
                </div>
                <div className="ck-tele-cell">
                  <span>{isActive ? 'LIVE PAYOUT' : 'MAX WIN'}</span>
                  <strong>
                    <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
                    {isActive
                      ? formatGems(game.payout)
                      : formatGems(Math.floor(betAmount * CHICKEN_MAX_MULT[activeRisk]))}
                  </strong>
                </div>
              </div>

              <div className="ck-survival-row">
                <span>NEXT STEP SURVIVAL</span>
                <strong className={nextStepSurvivePct >= 65 ? 'green' : nextStepSurvivePct >= 45 ? 'gold' : 'ck-red'}>
                  {nextStepSurvivePct.toFixed(1)}% SAFE
                </strong>
              </div>
            </div>

            {/* Pinned Primary & Cashout Actions */}
            <div className="ck-actions">
              {isActive ? (
                <>
                  <button
                    type="button"
                    className="bevel-gold ck-jump-btn"
                    disabled={busy}
                    onClick={() => void crossNextLane()}
                  >
                    CROSS LANE #{curStep + 1} · {fmtMult(nextMult)}
                  </button>
                  <button
                    type="button"
                    className="xg-cashout-btn ck-cash-btn"
                    disabled={curStep < 1 || busy}
                    onClick={() => void cashoutRun()}
                  >
                    {curStep > 0
                      ? `CASH OUT ${formatGems(game.payout)} GEMS`
                      : 'CROSS 1 LANE TO CASH OUT'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="bevel-gold ck-jump-btn"
                  disabled={busy}
                  onClick={() => void startRun()}
                >
                  START CROSSING
                </button>
              )}
            </div>
          </div>

          {/* Crisp Hotkeys Footer */}
          <div className="ck-hotkeys">
            <span><kbd>SPACE</kbd> JUMP LANE</span>
            <span><kbd>C</kbd> CASH OUT</span>
          </div>
        </div>

        {/* Right Cinema 2D Canvas Highway Stage */}
        <div className="xg-stage ck-stage">
          <div className="xg-stage-header ck-stage-top">
            <div className="xg-stage-pills">
              <span className="xg-chip">
                LANE <strong>{safeStepsCleared} / {totalLanes}</strong>
              </span>
              <span className="xg-chip">
                CURRENT <strong className="gold">{fmtMult(curMult)}</strong>
              </span>
              {liveProfit > 0 && (
                <span className="xg-chip ck-profit-chip">
                  PROFIT <strong className="green">+{formatGems(liveProfit)}</strong>
                </span>
              )}
            </div>
            <span className="xg-chip ck-hint-chip">
              {isActive
                ? 'Click highway or press SPACE to jump!'
                : 'Select difficulty & click START CROSSING'}
            </span>
          </div>

          <div
            ref={viewportRef}
            className="ck-viewport"
            onClick={() => isActive && !busy && void crossNextLane()}
          >
            <canvas ref={canvasRef} className="ck-canvas" />
          </div>

          {game?.crashed && (
            <div className="ck-crash-banner">
              💥 SMASHED ON LANE {curStep}! Click START CROSSING or press SPACE to try again.
            </div>
          )}

          {/* Scrollable Lane Multiplier Roadmap */}
          <div className="ck-roadmap-wrap">
            <div className="ck-roadmap-label">
              <span>HIGHWAY MULTIPLIERS</span>
              <span>{RISK_META[activeRisk].label} · {totalLanes} STEPS</span>
            </div>
            <div className="ck-roadmap" ref={roadmapRef}>
              {Array.from({ length: totalLanes }, (_, idx) => {
                const laneNum = idx + 1;
                const mVal = (multTable[laneNum] || 100) / 100;
                const isCleared = idx < safeStepsCleared;
                const isCrash = Boolean(game?.crashed && idx === safeStepsCleared);
                const isNext = !game?.crashed && idx === safeStepsCleared;
                const isFinish = laneNum === totalLanes;
                return (
                  <div
                    key={laneNum}
                    className={`ck-road-chip ${isCleared ? 'is-cleared' : ''} ${isNext ? 'is-next' : ''} ${
                      isCrash ? 'is-crash' : ''
                    } ${isFinish ? 'is-finish' : ''}`}
                  >
                    <span className="ck-road-step">{isFinish ? '🏁' : `#${laneNum}`}</span>
                    <strong>{fmtMult(mVal)}</strong>
                  </div>
                );
              })}
            </div>
          </div>

          {winPopup && (
            <div className="xg-win-popup">
              <div className="xg-win-kicker">{winPopup.kicker}</div>
              <div className="xg-win-mult">{fmtMult(winPopup.mult)}</div>
              <div className="xg-win-amt">
                <img src="/assets/icons/coin.png" width={16} height={16} alt="" />+{formatGems(winPopup.payout)}
              </div>
            </div>
          )}
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
