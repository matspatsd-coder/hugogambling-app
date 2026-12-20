import React, { useState, useEffect, useRef, useMemo } from 'react';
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

function getChickenMultipliers(risk: ChickenRisk): number[] {
  const count = CHICKEN_LANES[risk];
  const step = Math.pow(CHICKEN_MAX_MULT[risk], 1 / count);
  const arr = [100];
  for (let i = 1; i <= count; i++) arr.push(Math.round(100 * Math.pow(step, i)));
  return arr;
}

// 1:1 Canvas Geometry & Spritesheet Constants from chicken-canvas-engine.js (d9de)
const FRAME_W = 895;
const FRAME_H = 783;
const SHEETS = {
  idle: { cols: 5, count: 25, frameMs: 80 },
  jump: { cols: 5, count: 15, frameMs: 24 },
  die: { cols: 5, count: 10, frameMs: 28 },
};
const CHICKEN_DRAW_W = 130;
const CHICKEN_DRAW_H = CHICKEN_DRAW_W * (FRAME_H / FRAME_W);
const CRASH_DUR_MS = 1100;
const LANE_STEP = 96;
const LANE_HEIGHT = 280;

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
      step: game ? (game.crashed ? Math.max(0, game.step - 1) : game.step) : 0,
      gameState: mode,
    };
  }, [game, activeRisk, totalLanes, multTable]);

  // Complete 60fps HTML5 2D Canvas Highway Engine (ported 1:1 from d9de + HugoGambling palette!)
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
    const chickenBaseY = () => 0.68 * canvasH + 22;
    const chickenHitY = () => chickenBaseY() - 0.75 * CHICKEN_DRAW_H;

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
      const dur = lane === -1 ? 500 : 850 + Math.random() * 650;
      return {
        lane,
        img: cars[Math.floor(Math.random() * cars.length)] || null,
        duration: dur,
        startedAt: now - (randomOffset && lane !== -1 ? Math.random() * dur : 0),
        progress: 0,
      };
    };

    const nowInit = performance.now();
    for (let i = 0; i < 4; i++) traffic.push(spawnCar(nowInit, true));

    // HugoGambling Purple-Gold Lane Pad Palette
    const PAD_STYLES = {
      future: { fill: 'rgba(26, 21, 56, 0.82)', stroke: 'rgba(134, 111, 234, 0.28)', text: '#d2cbfa' },
      next: { fill: 'rgba(252, 163, 30, 0.18)', stroke: 'rgba(252, 163, 30, 0.92)', text: '#ffd37a' },
      passed: { fill: 'rgba(89, 232, 120, 0.22)', stroke: 'rgba(89, 232, 120, 0.6)', text: '#ffffff' },
      crash: { fill: 'rgba(255, 81, 65, 0.24)', stroke: 'rgba(255, 81, 65, 0.9)', text: '#ff8a80' },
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
        const desired = chickenX + LANE_STEP / 2 - 0.35 * vpW;
        viewport.scrollLeft = Math.max(0, Math.min(desired, canvasW - vpW));
      }

      // Draw HugoGambling Cosmic Highway Asphalt
      ctx.clearRect(0, 0, canvasW, canvasH);
      ctx.fillStyle = '#1b1638';
      ctx.fillRect(0, 0, canvasW, canvasH);
      // Start sidewalk curb
      ctx.fillStyle = '#292254';
      ctx.fillRect(0, 0, LANE_STEP, canvasH);
      ctx.fillStyle = 'rgba(252, 163, 30, 0.55)';
      ctx.fillRect(LANE_STEP - 4, 0, 4, canvasH);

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

        // Checkered finish strip
        if (isFinish) {
          const sq = LANE_STEP / 4;
          const rowsN = Math.ceil(canvasH / sq);
          for (let r = 0; r < rowsN; r++) {
            for (let c = 0; c < 4; c++) {
              ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(255,255,255,0.85)' : '#1e193f';
              ctx.fillRect(leftEdge + c * sq, r * sq, sq, sq);
            }
          }
        }

        // Dashed lane divider
        const dash = canvasH / 10;
        ctx.save();
        ctx.strokeStyle = 'rgba(173, 163, 239, 0.24)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.setLineDash([dash, dash]);
        ctx.lineDashOffset = dash / 2;
        ctx.beginPath();
        ctx.moveTo(leftEdge, 0);
        ctx.lineTo(leftEdge, canvasH);
        ctx.stroke();
        ctx.restore();

        // Multiplier pad
        const isNext = laneIdx === st.step && (st.gameState === 'playing' || st.gameState === 'idle');
        const kind = isCrashLane ? 'crash' : isPassed ? 'passed' : isNext ? 'next' : 'future';
        const style = PAD_STYLES[kind];
        const padW = Math.round(0.78 * LANE_STEP);
        const padH = 44;
        const px = cx - padW / 2;
        const py = 0.68 * canvasH - padH / 2;

        ctx.save();
        if (isFinish) {
          roundRectPath(ctx, px, py, padW, padH, 10);
          ctx.fillStyle = '#181333';
          ctx.fill();
        }
        roundRectPath(ctx, px, py + 3, padW, padH, 10);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fill();
        roundRectPath(ctx, px, py, padW, padH, 10);
        ctx.fillStyle = style.fill;
        ctx.fill();
        if (kind === 'next') {
          const pulse = 0.5 + 0.5 * Math.sin(now / 300);
          ctx.shadowColor = `rgba(252, 163, 30, ${0.4 + 0.4 * pulse})`;
          ctx.shadowBlur = 12 + 10 * pulse;
        }
        ctx.lineWidth = 2;
        ctx.strokeStyle = style.stroke;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = style.text;
        ctx.font = '800 13.5px Rubik, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const mVal = (st.multipliers[laneIdx + 1] || 100) / 100;
        const label = mVal >= 100 ? `${Math.round(mVal)}x` : `${mVal.toFixed(2)}x`;
        ctx.fillText(label, cx, 0.68 * canvasH + 1);
        ctx.restore();

        // Blinking gold-black construction barrier on passed lanes
        if (isPassed && !isCrashLane) {
          const t0 = passedMarkerTimes[laneIdx];
          const prog = t0 ? Math.min(1, (now - t0) / 380) : 1;
          const yOff = 30 * (1 - easeOutBack(prog));
          const alpha = Math.min(1, prog / 0.4);
          const bw = Math.round(0.76 * LANE_STEP);
          const bh = 22;
          const legH = 18;
          const bx = cx - bw / 2;
          const by = 0.34 * canvasH - bh / 2 + yOff;

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.beginPath();
          ctx.ellipse(cx, 0.34 * canvasH + bh / 2 + legH + 2, 0.45 * bw, 4, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#403874';
          roundRectPath(ctx, bx + 8, by + bh - 2, 6, legH + 2, 2);
          ctx.fill();
          roundRectPath(ctx, bx + bw - 14, by + bh - 2, 6, legH + 2, 2);
          ctx.fill();

          roundRectPath(ctx, bx, by, bw, bh, 5);
          ctx.save();
          ctx.clip();
          ctx.fillStyle = '#1b1638';
          ctx.fillRect(bx, by, bw, bh);
          ctx.fillStyle = '#fca31e';
          for (let sx = bx - bh; sx < bx + bw + bh; sx += 16) {
            ctx.beginPath();
            ctx.moveTo(sx, by + bh);
            ctx.lineTo(sx + 8, by + bh);
            ctx.lineTo(sx + 8 + bh, by);
            ctx.lineTo(sx + bh, by);
            ctx.closePath();
            ctx.fill();
          }
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.fillRect(bx, by, bw, 3);
          ctx.restore();

          roundRectPath(ctx, bx, by, bw, bh, 5);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(0,0,0,0.5)';
          ctx.stroke();

          // Blinking warning beacon
          const glow = 0.55 + 0.45 * Math.sin(now / 240 + cx);
          ctx.shadowColor = `rgba(252, 163, 30, ${glow})`;
          ctx.shadowBlur = 12;
          ctx.fillStyle = `rgba(255, 214, 110, ${0.6 + 0.4 * glow})`;
          ctx.beginPath();
          ctx.arc(cx, by - 5, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Draw ambient passing traffic cars for this lane
        for (const car of traffic) {
          if (car.lane !== laneIdx) continue;
          if (st.gameState === 'crashed' && car.lane === crashStep) continue;
          if (imgReady(car.img)) {
            const cw = 0.72 * LANE_STEP;
            const ch = cw * (car.img.naturalHeight / car.img.naturalWidth);
            const cy = -ch + (canvasH + ch) * car.progress;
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
        const hh = imgReady(hazardImg) ? hw * (hazardImg.naturalHeight / hazardImg.naturalWidth) : 84;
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

  async function startRun() {
    if (!user) return setAuthModalOpen(true);
    if (betAmount < 1) return toast('Enter a valid bet amount.', 'error');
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
  }

  async function crossNextLane() {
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
  }

  async function cashoutRun() {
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
  }

  const curStep = game?.step || 0;
  const curMult = (multTable[curStep] || 100) / 100;
  const nextMult = (multTable[Math.min(totalLanes, curStep + 1)] || multTable[totalLanes]) / 100;

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/chicken.svg" width={24} height={24} alt="" />
          <h1>CHICKEN</h1>
          <span className="xg-rtp-pill">95% RTP · {totalLanes} LANES · UP TO {CHICKEN_MAX_MULT[activeRisk].toLocaleString()}x</span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      <div className="xg-layout">
        {/* Left Controls */}
        <div className="xg-controls">
          <div className="xg-field">
            <div className="xg-label">
              <span>BET AMOUNT</span>
              <span className="gold">{user ? formatGems(user.balance) : '0'} GEMS</span>
            </div>
            <div className="xg-input-row">
              <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
              <input
                value={betStr}
                disabled={isActive}
                onChange={(e) => setBetStr(e.target.value)}
                onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 1000))}
              />
              <div className="xg-quick-btns">
                <button type="button" className="xg-qbtn" disabled={isActive} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, Math.floor(betAmount / 2))))}>1/2</button>
                <button type="button" className="xg-qbtn" disabled={isActive} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, betAmount * 2)))}>2x</button>
                <button type="button" className="xg-qbtn" disabled={isActive} onClick={() => user && setBetStr(formatGemsInputDisplay(user.balance))}>MAX</button>
              </div>
            </div>
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>DIFFICULTY</span>
              <span>{totalLanes} LANES</span>
            </div>
            <div className="xg-pill-grid cols-2">
              {(['easy', 'medium', 'hard', 'expert'] as ChickenRisk[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`xg-pill ${activeRisk === r ? 'active' : ''}`}
                  disabled={isActive}
                  onClick={() => {
                    setRisk(r);
                    setGame(null);
                    setWinPopup(null);
                    playSound('click', 0.35);
                  }}
                >
                  {r.toUpperCase()} ({CHICKEN_LANES[r]})
                </button>
              ))}
            </div>
          </div>

          <div className="xg-stat-box">
            <span>NEXT LANE</span>
            <strong className="gold">{nextMult >= 100 ? `${Math.round(nextMult)}x` : `${nextMult.toFixed(2)}x`}</strong>
          </div>

          <div className="xg-stat-box">
            <span>{isActive ? 'CURRENT PAYOUT' : 'MAX MULTIPLIER'}</span>
            <strong>
              <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
              {isActive ? formatGems(game.payout) : `${CHICKEN_MAX_MULT[activeRisk].toLocaleString()}x`}
            </strong>
          </div>

          {isActive ? (
            <>
              <button
                type="button"
                className="bevel-gold xg-primary-btn"
                disabled={busy}
                onClick={() => void crossNextLane()}
              >
                CROSS NEXT LANE ({nextMult >= 100 ? `${Math.round(nextMult)}x` : `${nextMult.toFixed(2)}x`})
              </button>
              <button
                type="button"
                className="xg-cashout-btn"
                disabled={curStep < 1 || busy}
                onClick={() => void cashoutRun()}
              >
                CASH OUT {curStep > 0 ? `${formatGems(game.payout)} GEMS` : ''}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="bevel-gold xg-primary-btn"
              disabled={busy}
              onClick={() => void startRun()}
            >
              PLACE BET
            </button>
          )}
        </div>

        {/* Right 2D Canvas Highway Stage */}
        <div className="xg-stage ck-stage">
          <div className="xg-stage-header">
            <div className="xg-stage-pills">
              <span className="xg-chip">
                LANE <strong>{game?.crashed ? Math.max(0, curStep - 1) : curStep} / {totalLanes}</strong>
              </span>
              <span className="xg-chip">
                CURRENT <strong className="gold">{curMult.toFixed(2)}x</strong>
              </span>
            </div>
            <span className="xg-chip" style={{ color: '#ffd37a', borderColor: 'rgba(252,163,30,0.4)' }}>
              {isActive ? 'Click highway or CROSS NEXT LANE to jump!' : 'Select difficulty & Place Bet'}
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
              SMASHED ON LANE {curStep}! Better luck next crossing.
            </div>
          )}

          {winPopup && (
            <div className="xg-win-popup">
              <div className="xg-win-kicker">{winPopup.kicker}</div>
              <div className="xg-win-mult">{winPopup.mult.toFixed(2)}x</div>
              <div className="xg-win-amt">
                <img src="/assets/icons/coin.png" width={16} height={16} alt="" />+{formatGems(winPopup.payout)}
              </div>
            </div>
          )}
        </div>
      </div>

      <LiveBetsTable />
    </div>
  );
};
