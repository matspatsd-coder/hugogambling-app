import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { playSound } from '../utils/sound';
import { AlphaAnimation } from '../components/AlphaAnimation';
import { Avatar } from '../components/Avatar';
import './CrashPage.css';

const timeFromPayout = (n: number) => Math.log(Math.max(1, n)) / 6e-5;

function calcGraph(elapsed: number, payout: number, w: number, h: number) {
  const xStart = 20;
  const yStart = 20;
  let yMax = 2;
  let xMax = 10_000;
  if (elapsed > xMax) xMax = elapsed;
  if (payout > yMax) yMax = payout;
  yMax -= 1;
  const plotHeight = h - yStart;
  const plotWidth = w - xStart;
  const widthIncrement = w / xMax;
  const heightIncrement = h / yMax;
  return {
    xStart,
    yStart,
    canvasHeight: h,
    canvasWidth: w,
    yAxisValue: yMax,
    xAxisValue: xMax,
    plotHeight,
    plotWidth,
    widthIncrement,
    heightIncrement,
  };
}

function stepSize(val: number) {
  let limit = 0.4;
  let step = 0.1;
  for (;;) {
    if (val < limit) return step;
    limit *= 5;
    step *= 2;
    if (val < limit) return step;
    limit *= 2;
    step *= 5;
  }
}

export const CrashPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();
  const [state, setState] = useState<any>(null);
  const [mode, setMode] = useState<'manual' | 'auto'>('manual');
  const [betAmount, setBetAmount] = useState('10000');
  const [autoMulti, setAutoMulti] = useState('2.00');
  const [onWinPct, setOnWinPct] = useState('0');
  const [onLossPct, setOnLossPct] = useState('0');
  const [stopOnProfit, setStopOnProfit] = useState('0');
  const [stopOnLoss, setStopOnLoss] = useState('0');
  const [totalBetsLimit, setTotalBetsLimit] = useState('0');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoStats, setAutoStats] = useState({ placed: 0, netProfit: 0, baseBet: 10000, currentBet: 10000 });

  const [rocketPhase, setRocketPhase] = useState<'Hold' | 'Start' | 'Flying' | 'Explode'>('Hold');
  const [stageShake, setStageShake] = useState(false);
  const [now, setNow] = useState(Date.now());

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rocketRef = useRef<HTMLDivElement | null>(null);
  const prevStatusRef = useRef<string>('waiting');
  const lastAutoRoundRef = useRef<number>(0);
  const lastSettledRoundRef = useRef<number>(0);

  useEffect(() => {
    apiFetch('/api/crash/state').then(setState).catch(() => {});
    const u1 = subscribeWs('crash:state', (p) => setState(p.data));
    const u2 = subscribeWs('crash:tick', (p) => {
      setState((prev: any) =>
        prev
          ? {
              ...prev,
              payout: p.payout,
              bets: p.bets || prev.bets,
            }
          : prev
      );
    });
    const timer = setInterval(() => setNow(Date.now()), 50);
    return () => {
      u1();
      u2();
      clearInterval(timer);
    };
  }, [apiFetch, subscribeWs]);

  // Exact HugoGambling Rocket Launch & 45-degree Tilt Web Animations API Sequence
  useEffect(() => {
    const status = state?.status;
    if (!status || status === prevStatusRef.current) return;
    prevStatusRef.current = status;

    const el = rocketRef.current;
    if (status === 'waiting') {
      el?.getAnimations().forEach((a) => a.cancel());
      setRocketPhase('Hold');
      setStageShake(false);
    } else if (status === 'flying') {
      const parentW = el?.parentElement?.clientWidth || 900;
      const scale = Math.min(1, parentW / 900);
      const compact = scale < 1;
      const endLeft = compact ? Math.min(500 * scale, parentW - (el?.offsetWidth || 180) * 1.25) : 500;
      const midLeft = Math.min(350 * scale, endLeft);

      setRocketPhase('Start');
      el?.getAnimations().forEach((a) => a.cancel());
      el?.animate(
        [
          { left: compact ? '0px' : '-40px', offset: 0 },
          { left: `${Math.round(midLeft)}px`, offset: 1 },
        ],
        { delay: 700, duration: 300, fill: 'forwards', easing: 'cubic-bezier(.22, 1, .36, 1)' }
      );
      setTimeout(() => {
        if (prevStatusRef.current === 'flying') {
          setRocketPhase('Flying');
          el?.animate(
            [
              { left: `${Math.round(midLeft)}px`, bottom: '-40px', transform: 'rotate(0deg)', offset: 0 },
              {
                left: `${Math.round(endLeft)}px`,
                bottom: `${Math.round(80 * scale)}px`,
                transform: 'rotate(-45deg)',
                offset: 1,
              },
            ],
            { delay: 0, duration: 320, fill: 'forwards', easing: 'cubic-bezier(.22, 1, .36, 1)' }
          );
        }
      }, 1000);
    } else if (status === 'crashed') {
      setRocketPhase('Explode');
      setStageShake(true);
      setTimeout(() => setStageShake(false), 460);
      playSound('lose', 0.6);
    }
  }, [state?.status]);

  // AUTO-betting loop processor
  useEffect(() => {
    if (!autoRunning || !user || !state) return;

    if (state.status === 'crashed' && state.roundId !== lastSettledRoundRef.current) {
      const myRoundBet = state.bets?.find((b: any) => b.userId === user.id);
      if (myRoundBet) {
        lastSettledRoundRef.current = state.roundId;
        const delta = myRoundBet.cashedOut ? myRoundBet.payout - myRoundBet.amount : -myRoundBet.amount;
        const nextProfit = autoStats.netProfit + delta;
        const winAdj = Number(onWinPct) || 0;
        const lossAdj = Number(onLossPct) || 0;
        let nextBet = autoStats.currentBet;
        if (myRoundBet.cashedOut) {
          nextBet = winAdj !== 0 ? Math.max(10, Math.floor(nextBet * (1 + winAdj / 100))) : autoStats.baseBet;
        } else {
          nextBet = lossAdj !== 0 ? Math.max(10, Math.floor(nextBet * (1 + lossAdj / 100))) : autoStats.baseBet;
        }
        setAutoStats((s) => ({ ...s, netProfit: nextProfit, currentBet: nextBet }));
        setBetAmount(String(nextBet));

        const stopP = Number(stopOnProfit) || 0;
        const stopL = Number(stopOnLoss) || 0;
        const maxBets = Number(totalBetsLimit) || 0;
        if (stopP > 0 && nextProfit >= stopP) {
          setAutoRunning(false);
          toast(`Auto-bet stopped: Profit target +${formatGems(nextProfit)} Gems reached!`, 'success');
        } else if (stopL > 0 && -nextProfit >= stopL) {
          setAutoRunning(false);
          toast(`Auto-bet stopped: Stop-on-loss limit reached.`, 'info');
        } else if (maxBets > 0 && autoStats.placed >= maxBets) {
          setAutoRunning(false);
          toast(`Auto-bet completed ${maxBets} rounds.`, 'info');
        }
      }
    }

    if (state.status === 'waiting' && state.roundId !== lastAutoRoundRef.current) {
      const alreadyIn = state.bets?.some((b: any) => b.userId === user.id);
      if (!alreadyIn) {
        lastAutoRoundRef.current = state.roundId;
        const amt = Math.max(10, Math.floor(autoStats.currentBet || Number(betAmount) || 100));
        const multi = Math.max(1.01, Number(autoMulti) || 2);
        apiFetch('/api/crash/bet', {
          method: 'POST',
          body: JSON.stringify({ amount: amt, autoCashout: multi }),
        })
          .then((d) => {
            setBalanceLocal(d.balance);
            playSound('click', 0.4);
            setAutoStats((s) => ({ ...s, placed: s.placed + 1 }));
          })
          .catch((err: any) => {
            setAutoRunning(false);
            toast(`Auto-bet stopped: ${err.message}`, 'error');
          });
      }
    }
  }, [
    autoRunning,
    state,
    user,
    autoStats,
    onWinPct,
    onLossPct,
    stopOnProfit,
    stopOnLoss,
    totalBetsLimit,
    autoMulti,
    betAmount,
    apiFetch,
    setBalanceLocal,
    toast,
  ]);

  // Enhanced HTML5 Canvas 2D Graph Curve + Glowing Bloom & Leading Energy Orb
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const draw = () => {
      canvas.width = stage.clientWidth;
      canvas.height = stage.clientHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const payout = Math.max(1, Number(state?.payout || 1));
      const elapsed = state?.status === 'waiting' ? 0 : timeFromPayout(payout);
      const g = calcGraph(elapsed, payout, canvas.width, canvas.height);
      const isCrashed = state?.status === 'crashed';

      // Horizontal Grid & Right-Ruler Y-Axis Labels
      const yStep = stepSize(payout);
      ctx.lineWidth = 1;
      ctx.font = 'normal normal bold 13px Geogrotesque Wide, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      for (let y = yStep, i = 0; y < g.yAxisValue && i < 100; y += yStep, i++) {
        const py = g.plotHeight - y * g.heightIncrement;
        const label = (y + 1).toFixed(2) + 'x';
        const w = ctx.measureText(label).width;
        ctx.fillText(label, g.plotWidth - w, py - 5);
        ctx.beginPath();
        ctx.moveTo(g.plotWidth, py);
        ctx.setLineDash([20, 10]);
        ctx.lineTo(20, py);
        ctx.strokeStyle = 'rgba(130, 80, 110, 0.28)';
        ctx.stroke();
      }

      // Bottom Time X-Axis Labels
      const xStep = stepSize(g.xAxisValue);
      const xSpacing = g.plotWidth / (g.xAxisValue / xStep);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      for (let x = 0, idx = 0; x < g.xAxisValue && idx < 100; x += xStep, idx++) {
        const sec = Math.round(x / 1000);
        const txt = sec + 's';
        const w = ctx.measureText(txt).width;
        const px = idx * xSpacing + g.xStart;
        ctx.fillText(txt, px - w / 2, g.plotHeight + 12);
      }

      // Glowing Exponential Curve + Subtle Under-Area Fill + Tip Orb
      if (payout > 1) {
        const lineColor = isCrashed ? '#EC4040' : '#ff9900';
        let tipX = 0;
        let tipY = g.canvasHeight - g.yStart;

        // Subtle vertical gradient fill under the curve
        ctx.save();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(0, g.canvasHeight - g.yStart);
        for (let u = 1; u <= payout; u += 0.01) {
          const t = timeFromPayout(u);
          const y = g.canvasHeight - (u - 1) * g.heightIncrement - g.yStart;
          const x = t * g.widthIncrement;
          ctx.lineTo(x, y);
          tipX = x;
          tipY = y;
        }
        ctx.lineTo(tipX, g.canvasHeight - g.yStart);
        ctx.closePath();
        const fillGrad = ctx.createLinearGradient(0, tipY, 0, g.canvasHeight);
        fillGrad.addColorStop(0, isCrashed ? 'rgba(236, 64, 64, 0.24)' : 'rgba(255, 153, 0, 0.24)');
        fillGrad.addColorStop(1, 'rgba(255, 153, 0, 0)');
        ctx.fillStyle = fillGrad;
        ctx.fill();
        ctx.restore();

        // Main glowing curve stroke
        ctx.save();
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 3.5;
        ctx.shadowColor = isCrashed ? 'rgba(236, 64, 64, 0.85)' : 'rgba(255, 153, 0, 0.9)';
        ctx.shadowBlur = 16;
        ctx.setLineDash([]);
        ctx.beginPath();
        for (let u = 1; u <= payout; u += 0.01) {
          const t = timeFromPayout(u);
          const y = g.canvasHeight - (u - 1) * g.heightIncrement - g.yStart;
          const x = t * g.widthIncrement;
          if (u === 1) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Glowing leading orb at tip
        ctx.beginPath();
        ctx.arc(tipX, tipY, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = isCrashed ? '#FF8D86' : '#FFF3C4';
        ctx.shadowBlur = 22;
        ctx.fill();
        ctx.restore();
      }
    };

    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [state?.payout, state?.status]);

  const myBet = user ? state?.bets?.find((b: any) => b.userId === user.id) : null;
  const waitLeftSec = Math.max(0, ((state?.waitEndsAt || now) - now) / 1000);
  const canCashout = Boolean(myBet && !myBet.cashedOut && state?.status === 'flying');
  const totalPot = (state?.bets || []).reduce((s: number, b: any) => s + Number(b.amount || 0), 0);

  async function placeBet() {
    if (!user) return setAuthModalOpen(true);
    try {
      const d = await apiFetch('/api/crash/bet', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(betAmount),
          autoCashout: Number(autoMulti) >= 1.01 ? Number(autoMulti) : null,
        }),
      });
      setBalanceLocal(d.balance);
      playSound('click', 0.5);
      toast('Entered the Dragon Realm!', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  function toggleAuto() {
    if (!user) return setAuthModalOpen(true);
    if (autoRunning) {
      setAutoRunning(false);
      toast('Auto-bet stopped.', 'info');
    } else {
      const base = Math.max(10, Math.floor(Number(betAmount) || 1000));
      setAutoStats({ placed: 0, netProfit: 0, baseBet: base, currentBet: base });
      lastAutoRoundRef.current = 0;
      setAutoRunning(true);
      toast('Auto-bet started! Entering every round automatically.', 'success');
    }
  }

  async function cashout() {
    try {
      const d = await apiFetch('/api/crash/cashout', { method: 'POST' });
      setBalanceLocal(d.balance);
      playSound('win', 0.8);
      toast(`Cashed out at ${d.multi.toFixed(2)}x (+${formatGems(d.payout)} Gems)!`, 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  return (
    <div className="cr-container fadein">
      {/* Header */}
      <div className="cr-header">
        <img src="/assets/icons/crash.svg" height={14} width={14} alt="" />
        <p>CRASH</p>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: '#9F9AC8' }}>
          ROUND #{state?.roundId || '—'} · HASH {state?.serverSeedHash?.slice(0, 12)}…
        </span>
      </div>

      {/* Main Split Content (275px Left + End-Dimension Stage Right) */}
      <div className="cr-content">
        <div className="cr-betting">
          <div className="cr-options">
            <button
              type="button"
              className={`cr-option ${mode === 'manual' ? 'active' : ''}`}
              onClick={() => {
                setMode('manual');
                if (autoRunning) setAutoRunning(false);
              }}
            >
              MANUAL
            </button>
            <button
              type="button"
              className={`cr-option ${mode === 'auto' ? 'active' : ''}`}
              onClick={() => setMode('auto')}
            >
              AUTO
            </button>
          </div>

          <div className="cr-inputs">
            <div className="cr-input-wrapper">
              <div className="cr-input-header">
                <p>BET AMOUNT</p>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="bevel-light"
                    disabled={autoRunning}
                    style={{ padding: '1px 5px', fontSize: 10 }}
                    onClick={() => setBetAmount(String(Math.max(10, Math.floor(Number(betAmount) / 2))))}
                  >
                    1/2
                  </button>
                  <button
                    type="button"
                    className="bevel-light"
                    disabled={autoRunning}
                    style={{ padding: '1px 5px', fontSize: 10 }}
                    onClick={() => setBetAmount(String(Math.floor(Number(betAmount) * 2)))}
                  >
                    2X
                  </button>
                  <button
                    type="button"
                    className="bevel-light"
                    disabled={autoRunning}
                    style={{ padding: '1px 5px', fontSize: 10 }}
                    onClick={() => user && setBetAmount(String(Math.floor(user.balance)))}
                  >
                    MAX
                  </button>
                </div>
              </div>
              <div className="cr-input-container">
                <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
                <input
                  type="number"
                  placeholder="0"
                  disabled={autoRunning}
                  value={betAmount}
                  onChange={(e) => setBetAmount(e.target.value)}
                />
              </div>
            </div>

            <div className="cr-input-wrapper">
              <div className="cr-input-header">
                <p>X MULTIPLIER</p>
              </div>
              <div className="cr-input-container">
                <input
                  type="number"
                  step="0.1"
                  min="1.01"
                  placeholder="2.00"
                  disabled={autoRunning}
                  value={autoMulti}
                  onChange={(e) => setAutoMulti(e.target.value)}
                />
              </div>
            </div>

            {mode === 'auto' && (
              <>
                <div className="cr-split">
                  <div className="cr-input-wrapper">
                    <div className="cr-input-header">
                      <p>% ON WIN</p>
                    </div>
                    <div className="cr-input-container">
                      <input type="number" placeholder="0" disabled={autoRunning} value={onWinPct} onChange={(e) => setOnWinPct(e.target.value)} />
                    </div>
                  </div>
                  <div className="cr-input-wrapper">
                    <div className="cr-input-header">
                      <p>% ON LOSS</p>
                    </div>
                    <div className="cr-input-container">
                      <input type="number" placeholder="0" disabled={autoRunning} value={onLossPct} onChange={(e) => setOnLossPct(e.target.value)} />
                    </div>
                  </div>
                </div>

                <div className="cr-split">
                  <div className="cr-input-wrapper">
                    <div className="cr-input-header">
                      <p>STOP PROFIT</p>
                    </div>
                    <div className="cr-input-container">
                      <input type="number" placeholder="0" disabled={autoRunning} value={stopOnProfit} onChange={(e) => setStopOnProfit(e.target.value)} />
                    </div>
                  </div>
                  <div className="cr-input-wrapper">
                    <div className="cr-input-header">
                      <p>STOP LOSS</p>
                    </div>
                    <div className="cr-input-container">
                      <input type="number" placeholder="0" disabled={autoRunning} value={stopOnLoss} onChange={(e) => setStopOnLoss(e.target.value)} />
                    </div>
                  </div>
                </div>

                <div className="cr-input-wrapper">
                  <div className="cr-input-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <svg width="15" height="8" viewBox="0 0 15 8" fill="#9F9AC8">
                        <path d="M11.227 0C10.68 0 10.14.11 9.64.34 9.15.57 8.71.9 8.35 1.31L7.8 1.95 9.04 3.39 9.77 2.54C10.15 2.1 10.68 1.88 11.23 1.88 12.27 1.88 13.13 2.71 13.13 3.75 13.13 4.78 12.27 5.62 11.23 5.62 10.68 5.62 10.15 5.39 9.78 4.95L6.62 1.31C5.9.48 4.86 0 3.75 0 1.68 0 0 1.68 0 3.75 0 5.82 1.68 7.49 3.75 7.49 4.86 7.49 5.9 7.01 6.62 6.18L7.18 5.54 5.94 4.11 5.2 4.95C4.83 5.39 4.3 5.62 3.75 5.62 2.71 5.62 1.85 4.78 1.85 3.75 1.85 2.71 2.71 1.88 3.75 1.88 4.3 1.88 4.83 2.1 5.2 2.54L8.35 6.18C9.08 7.02 10.12 7.5 11.23 7.5 13.3 7.5 15 5.82 15 3.75 15 1.68 13.3 0 11.23 0Z" />
                      </svg>
                      <p>TOTAL BETS</p>
                    </div>
                    {autoRunning && <span className="gold">{autoStats.placed}</span>}
                  </div>
                  <div className="cr-input-container">
                    <input type="number" min="0" placeholder="0" disabled={autoRunning} value={totalBetsLimit} onChange={(e) => setTotalBetsLimit(e.target.value)} />
                  </div>
                </div>
              </>
            )}

            {canCashout ? (
              <button type="button" className="bevel-gold cr-bet-btn active" onClick={cashout}>
                CASHOUT ({formatGems(Math.floor(myBet.amount * (state?.payout || 1)))})
              </button>
            ) : mode === 'auto' ? (
              <button
                type="button"
                className={`bevel-gold cr-bet-btn ${autoRunning ? 'active' : ''}`}
                onClick={toggleAuto}
              >
                {autoRunning
                  ? `STOP AUTO (${autoStats.netProfit >= 0 ? '+' : ''}${formatGems(autoStats.netProfit)})`
                  : 'START AUTO BETTING'}
              </button>
            ) : (
              <button
                type="button"
                className={`bevel-gold cr-bet-btn ${myBet && !myBet.cashedOut ? 'active' : ''}`}
                disabled={state?.status !== 'waiting' || Boolean(myBet)}
                onClick={placeBet}
              >
                {myBet
                  ? myBet.cashedOut
                    ? `CASHED OUT @ ${Number(myBet.cashoutAt).toFixed(2)}x`
                    : 'IN DRAGON REALM'
                  : 'ENTER THE DRAGON REALM'}
              </button>
            )}
          </div>

          {/* Players List (Manual Mode) */}
          {mode === 'manual' && (
            <div className="cr-bets-box">
              <div className="cr-bets-header">
                <p>{state?.bets?.length || 0} PLAYERS</p>
                <p className="gold" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <img src="/assets/icons/coin.png" height={15} alt="" />
                  {formatGems(totalPot)}
                </p>
              </div>
              <div className="cr-bets-list">
                {(state?.bets || []).map((b: any, i: number) => {
                  const won = Boolean(b.cashedOut);
                  const lost = !won && state?.status === 'crashed';
                  return (
                    <div key={`${b.userId}-${i}`} className={`cr-bet-row ${won ? 'won' : lost ? 'crashed' : ''}`}>
                      <div className="cr-row-section">
                        <Avatar username={b.username} xp={b.xp} size={22} />
                        <p style={{ maxWidth: 85, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {b.username}
                        </p>
                      </div>
                      {won && <p className="cr-row-multi">{Number(b.cashoutAt).toFixed(2)}x</p>}
                      <div className="cr-row-section">
                        <img src="/assets/icons/coin.png" height={15} width={15} alt="" />
                        <p className={won ? 'gold' : ''}>
                          {won ? '+' : lost ? '-' : ''}
                          {formatGems(won ? b.payout : b.amount)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right End-Dimension Stage */}
        <div
          ref={stageRef}
          className={`cr-stage ${state?.status === 'crashed' ? 'crashed' : ''} ${stageShake ? 'shake' : ''}`}
        >
          {/* Right Vertical Ruler Bar */}
          <div className="cr-ruler" />

          {/* History Plates */}
          <div className="cr-history">
            {(state?.history || []).slice(0, 10).map((h: any, idx: number) => {
              const tier = h.multi >= 10 ? 'gold' : h.multi >= 2 ? 'green' : 'silver';
              return (
                <div key={`${h.id}-${idx}`} className={`cr-plate ${tier}`}>
                  <p>x{Number(h.multi).toFixed(2)}</p>
                </div>
              );
            })}
          </div>

          {/* Top-Left Round Info & Massive 84px Gold Multiplier */}
          <div className="cr-round-info">
            {state?.status === 'waiting' ? (
              <>
                <p>ENTERING DRAGON REALM</p>
                <p className="cr-countdown">
                  STARTING IN&nbsp;<span className="white">{waitLeftSec.toFixed(2)}S</span>
                </p>
              </>
            ) : (
              <>
                <p>{state?.status === 'crashed' ? 'CRASHED' : 'CURRENT PAYOUT'}</p>
                <p className="cr-multi">{Number(state?.payout || 1).toFixed(2)}x</p>
              </>
            )}
          </div>

          {/* Canvas 2D Graph */}
          <div className="cr-canvas-wrap">
            <canvas ref={canvasRef} />
          </div>

          {/* Natural-Size Alpha Rocket / Dragon Animation */}
          <div ref={rocketRef} className="cr-dragon">
            <div className={rocketPhase === 'Flying' ? 'cr-dragon-bob' : ''}>
              <AlphaAnimation
                name={rocketPhase}
                loop={rocketPhase === 'Hold' || rocketPhase === 'Flying'}
                style={{ maxHeight: 280, width: 'auto', display: 'block' }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Exact 65px Footer */}
      <div className="cr-footer">
        <span>Provably Fair · Exact Curve t = ln(x) / 0.00006</span>
        <span className="green bold">100% MINECRAFT GEMS ECONOMY</span>
      </div>
    </div>
  );
};
