import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound } from '../utils/sound';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';

type PlinkoRisk = 'low' | 'medium' | 'high';

function comb(n: number, k: number): number {
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

function getPlinkoTable(rows: number, risk: PlinkoRisk): number[] {
  const exp = { low: 1.2, medium: 1.8, high: 2.6 }[risk];
  const probs: number[] = [];
  const weights: number[] = [];
  for (let k = 0; k <= rows; k++) {
    probs.push(comb(rows, k) / Math.pow(2, rows));
    weights.push(1 + Math.pow(Math.abs(k - rows / 2), exp));
  }
  const expected = probs.reduce((acc, p, idx) => acc + p * weights[idx], 0);
  return weights.map((w) => Math.round(((0.95 * w) / expected) * 100));
}

function getPlinkoProb(rows: number, bucket: number): number {
  return (comb(rows, bucket) / Math.pow(2, rows)) * 100;
}

function formatPlinkoMult(x100: number): string {
  const v = x100 / 100;
  return v >= 10 ? `${Math.round(v)}x` : `${v.toFixed(2).replace(/\.?0+$/, '')}x`;
}

function getPlinkoTier(x100: number): number {
  if (x100 < 100) return 0;
  if (x100 < 200) return 1;
  if (x100 < 500) return 2;
  if (x100 < 1500) return 3;
  return 4;
}

interface FlightSeg {
  t0: number;
  t1: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  bounce: boolean;
  pegKey?: string;
}

interface ActiveBall {
  id: string;
  startTs: number;
  totalDur: number;
  segs: FlightSeg[];
  bucket: number;
  multiplierX100: number;
  payout: number;
  amount: number;
  finalBalance: number;
  firedPegs: Set<string>;
  landed: boolean;
  el: HTMLDivElement | null;
}

export const PlinkoPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [modeTab, setModeTab] = useState<'manual' | 'auto'>('manual');
  const [betStr, setBetStr] = useState('1,000');
  const [risk, setRisk] = useState<PlinkoRisk>('medium');
  const [rows, setRows] = useState<number>(16);
  const [autoCount, setAutoCount] = useState('20');
  const [autoRunning, setAutoRunning] = useState(false);
  const [activeBallIds, setActiveBallIds] = useState<string[]>([]);
  const [hitPegs, setHitPegs] = useState<Record<string, number>>({});
  const [hitBuckets, setHitBuckets] = useState<Record<number, number>>({});
  const [hoveredBucket, setHoveredBucket] = useState<number | null>(null);
  const [history, setHistory] = useState<Array<{ id: string; multX100: number; tier: number }>>([]);
  const [stageSize, setStageSize] = useState({ w: 720, h: 520 });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const ballsRef = useRef<Map<string, ActiveBall>>(new Map());
  const autoStopRef = useRef(false);

  // Responsive ResizeObserver matching exact PlinkoGame.vue coordinates
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 100) {
        setStageSize({ w: r.width, h: Math.max(460, r.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geom = useMemo(() => {
    const clamp = (v: number, mn: number, mx: number) => Math.min(mx, Math.max(mn, v));
    const compact = stageSize.w < 620;
    const u = clamp(
      Math.min(
        (stageSize.w - (compact ? 24 : 156)) / (rows + 2),
        compact ? Infinity : (stageSize.h - 68) / (rows + 2.1),
        46
      ),
      15,
      46
    );
    const pegR = clamp(0.11 * u, 2.3, 4.8);
    const ballR = clamp(0.22 * u, 4.8, 10.2);
    const top = 1.05 * u;
    const bucketsTop = top + (rows - 1) * u + 0.64 * u;
    const bucketH = clamp(0.8 * u, 22, 36);
    const w = (rows + 2) * u;
    const h = bucketsTop + bucketH + 10;
    return { u, pegR, ballR, top, bucketsTop, bucketH, w, h };
  }, [rows, stageSize]);

  const table = useMemo(() => getPlinkoTable(rows, risk), [rows, risk]);
  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const maxMult = Math.max(...table) / 100;

  const pegs = useMemo(() => {
    const list: Array<{ key: string; cx: number; cy: number }> = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < r + 3; c++) {
        list.push({
          key: `${r}-${c}`,
          cx: geom.w / 2 + (c - (r + 2) / 2) * geom.u,
          cy: geom.top + r * geom.u,
        });
      }
    }
    return list;
  }, [rows, geom]);

  // Build exact analytical parabolic flight segments from server path[]
  const buildFlight = useCallback(
    (path: number[]) => {
      const { u, top, bucketsTop, w } = geom;
      const segs: FlightSeg[] = [];
      let t = 0;

      // Drop from center top onto peg (0, 1)
      const dropDur = 0.24;
      const startX = w / 2 + (Math.random() - 0.5) * u * 0.16;
      const p0x = w / 2;
      const p0y = top;
      segs.push({ t0: t, t1: t + dropDur, x0: startX, y0: top - 0.9 * u, x1: p0x, y1: p0y, bounce: false, pegKey: '0-1' });
      t += dropDur;

      const segDur = 0.155 + 0.007 * (16 - rows);
      let col = 1; // top middle peg index in row 0 (3 pegs: 0, 1, 2)
      let prevX = p0x;
      let prevY = p0y;

      for (let d = 0; d < path.length; d++) {
        const bit = path[d]; // 0 = left, 1 = right
        const isLast = d === path.length - 1;
        const dur = isLast ? segDur * 1.15 : segDur;
        let nextX: number;
        let nextY: number;
        let pegKey: string | undefined;

        if (!isLast) {
          col += bit; // in row d+1, peg indices shift by +0 (left) or +1 (right)
          nextX = w / 2 + (col - (d + 3) / 2) * u;
          nextY = top + (d + 1) * u;
          pegKey = `${d + 1}-${col}`;
        } else {
          const finalBucket = path.reduce((a, b) => a + b, 0);
          nextX = w / 2 + (finalBucket - rows / 2) * u;
          nextY = bucketsTop + geom.bucketH * 0.45;
        }
        segs.push({ t0: t, t1: t + dur, x0: prevX, y0: prevY, x1: nextX, y1: nextY, bounce: true, pegKey });
        t += dur;
        prevX = nextX;
        prevY = nextY;
      }

      return { segs, totalDur: t };
    },
    [geom, rows]
  );

  // Unified 60fps requestAnimationFrame loop for ALL simultaneous balls
  useEffect(() => {
    let rafId = 0;
    const tick = (nowMs: number) => {
      const { u, ballR } = geom;
      for (const [id, b] of ballsRef.current.entries()) {
        if (b.landed) continue;
        const elapsed = (nowMs - b.startTs) / 1000;
        let seg = b.segs[b.segs.length - 1];
        for (const s of b.segs) {
          if (elapsed <= s.t1) {
            seg = s;
            break;
          }
          if (s.pegKey && !b.firedPegs.has(s.pegKey)) {
            b.firedPegs.add(s.pegKey);
            const pk = s.pegKey;
            setHitPegs((prev) => ({ ...prev, [pk]: Date.now() }));
            playSound('dp_plinko_pop', 0.45);
          }
        }

        const n = Math.max(0, Math.min(1, (elapsed - seg.t0) / Math.max(0.001, seg.t1 - seg.t0)));
        let x: number;
        let y: number;
        if (seg.bounce) {
          const rx = n * (2 - n) * 0.55 + 0.45 * n;
          x = seg.x0 + (seg.x1 - seg.x0) * rx;
          y = seg.y0 + (seg.y1 - seg.y0) * n * n - 0.52 * u * n * (1 - n);
        } else {
          x = seg.x0 + (seg.x1 - seg.x0) * n;
          y = seg.y0 + (seg.y1 - seg.y0) * n * n;
        }

        if (b.el) {
          b.el.style.transform = `translate3d(${(x - ballR).toFixed(1)}px, ${(y - ballR).toFixed(1)}px, 0)`;
        }

        if (elapsed >= b.totalDur) {
          b.landed = true;
          if (b.el) b.el.classList.add('landed');
          setHitBuckets((prev) => ({ ...prev, [b.bucket]: Date.now() }));
          setHistory((prev) => [
            { id, multX100: b.multiplierX100, tier: getPlinkoTier(b.multiplierX100) },
            ...prev.slice(0, 7),
          ]);
          setBalanceLocal(b.finalBalance);
          if (b.payout > b.amount) {
            playSound('dp_cash', 0.65);
          } else {
            playSound('dp_plinko_pop', 0.3);
          }
          window.setTimeout(() => {
            ballsRef.current.delete(id);
            setActiveBallIds((prev) => prev.filter((x) => x !== id));
          }, 260);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [geom, setBalanceLocal]);

  const dropBall = useCallback(async () => {
    if (!user) {
      setAuthModalOpen(true);
      return false;
    }
    if (betAmount < 1) {
      toast('Enter a valid bet amount.', 'error');
      return false;
    }
    try {
      const d = await apiFetch('/api/plinko/bet', {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount, rows, risk }),
      });
      setBalanceLocal(d.balanceAfterBet);
      const { segs, totalDur } = buildFlight(d.game.path);
      const id = d.game.id;
      const ball: ActiveBall = {
        id,
        startTs: performance.now(),
        totalDur,
        segs,
        bucket: d.game.bucket,
        multiplierX100: d.game.multiplierX100,
        payout: d.game.payout,
        amount: d.game.amount,
        finalBalance: d.balance,
        firedPegs: new Set(),
        landed: false,
        el: null,
      };
      ballsRef.current.set(id, ball);
      setActiveBallIds((prev) => [...prev, id]);
      return true;
    } catch (err: any) {
      toast(err.message, 'error');
      return false;
    }
  }, [user, betAmount, rows, risk, apiFetch, setBalanceLocal, buildFlight, setAuthModalOpen, toast]);

  const runAutoDrop = useCallback(async () => {
    if (!user) return setAuthModalOpen(true);
    const maxBalls = Math.max(0, Math.floor(Number(autoCount) || 0));
    setAutoRunning(true);
    autoStopRef.current = false;
    let dropped = 0;
    while (!autoStopRef.current && (maxBalls === 0 || dropped < maxBalls)) {
      const ok = await dropBall();
      if (!ok) break;
      dropped += 1;
      await new Promise((r) => setTimeout(r, 260));
    }
    setAutoRunning(false);
  }, [user, autoCount, dropBall, setAuthModalOpen]);

  useEffect(() => {
    return () => {
      autoStopRef.current = true;
    };
  }, []);

  const hasFlyingBalls = activeBallIds.length > 0;

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/plinko.svg" width={24} height={24} alt="" />
          <h1>PLINKO</h1>
          <span className="xg-rtp-pill">95% RTP · {rows} ROWS · MAX {maxMult}x</span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      <div className="xg-layout">
        {/* Left Controls */}
        <div className="xg-controls">
          <div className="xg-tabs">
            <button
              type="button"
              className={`xg-tab ${modeTab === 'manual' ? 'active' : ''}`}
              disabled={autoRunning}
              onClick={() => setModeTab('manual')}
            >
              MANUAL
            </button>
            <button
              type="button"
              className={`xg-tab ${modeTab === 'auto' ? 'active' : ''}`}
              disabled={autoRunning}
              onClick={() => setModeTab('auto')}
            >
              AUTO DROP
            </button>
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>BET AMOUNT</span>
              <span className="gold">{user ? formatGems(user.balance) : '0'} GEMS</span>
            </div>
            <div className="xg-input-row">
              <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
              <input
                value={betStr}
                disabled={autoRunning}
                onChange={(e) => setBetStr(e.target.value)}
                onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 1000))}
              />
              <div className="xg-quick-btns">
                <button type="button" className="xg-qbtn" disabled={autoRunning} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, Math.floor(betAmount / 2))))}>1/2</button>
                <button type="button" className="xg-qbtn" disabled={autoRunning} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, betAmount * 2)))}>2x</button>
                <button type="button" className="xg-qbtn" disabled={autoRunning} onClick={() => user && setBetStr(formatGemsInputDisplay(user.balance))}>MAX</button>
              </div>
            </div>
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>RISK LEVEL</span>
            </div>
            <div className="xg-pill-grid cols-3">
              {(['low', 'medium', 'high'] as PlinkoRisk[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`xg-pill ${risk === r ? 'active' : ''}`}
                  disabled={hasFlyingBalls || autoRunning}
                  onClick={() => {
                    setRisk(r);
                    playSound('click', 0.35);
                  }}
                >
                  {r.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>ROWS</span>
              <span className="gold">{rows} ROWS ({rows + 1} BUCKETS)</span>
            </div>
            <input
              type="range"
              min={8}
              max={16}
              step={1}
              value={rows}
              disabled={hasFlyingBalls || autoRunning}
              onChange={(e) => setRows(Number(e.target.value))}
              style={{ width: '100%', accentColor: '#FCA31E' }}
            />
          </div>

          {modeTab === 'auto' && (
            <div className="xg-field">
              <div className="xg-label">
                <span>BALLS TO DROP (0 = ∞)</span>
              </div>
              <div className="xg-input-row">
                <input
                  type="number"
                  min={0}
                  value={autoCount}
                  disabled={autoRunning}
                  onChange={(e) => setAutoCount(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="xg-stat-box">
            <span>TOP PAYOUT</span>
            <strong className="gold">
              <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
              {formatGems(Math.floor(betAmount * maxMult))}
            </strong>
          </div>

          <div className="xg-stat-box">
            <span>ACTIVE BALLS</span>
            <strong>{activeBallIds.length}</strong>
          </div>

          {modeTab === 'auto' ? (
            <button
              type="button"
              className={autoRunning ? 'bevel xg-primary-btn' : 'bevel-gold xg-primary-btn'}
              onClick={() => {
                if (autoRunning) autoStopRef.current = true;
                else void runAutoDrop();
              }}
            >
              {autoRunning ? 'STOP AUTO DROP' : 'START AUTO DROP'}
            </button>
          ) : (
            <button type="button" className="bevel-gold xg-primary-btn" onClick={() => void dropBall()}>
              DROP BALL
            </button>
          )}
        </div>

        {/* Right SVG Pegboard Stage */}
        <div className="xg-stage" ref={stageRef}>
          <div className="pl-stage-wrap">
            <div className="pl-board" style={{ width: geom.w, height: geom.h }}>
              <svg className="pl-pegs-svg" viewBox={`0 0 ${geom.w} ${geom.h}`}>
                {pegs.map((p) => {
                  const hitTs = hitPegs[p.key];
                  const isHit = Boolean(hitTs && Date.now() - hitTs < 450);
                  return (
                    <g key={p.key} className={`pl-peg ${isHit ? 'hit' : ''}`}>
                      <circle className="pl-peg-ring" cx={p.cx} cy={p.cy} r={geom.pegR * 2.5} />
                      <circle className="pl-peg-dot" cx={p.cx} cy={p.cy} r={geom.pegR} />
                    </g>
                  );
                })}
              </svg>

              {activeBallIds.map((id) => (
                <div
                  key={id}
                  className="pl-ball"
                  style={{ width: geom.ballR * 2, height: geom.ballR * 2 }}
                  ref={(el) => {
                    const b = ballsRef.current.get(id);
                    if (b) b.el = el;
                  }}
                />
              ))}

              <div
                className="pl-buckets"
                style={{ top: geom.bucketsTop, height: geom.bucketH }}
              >
                {table.map((multX100, idx) => {
                  const tier = getPlinkoTier(multX100);
                  const hitTs = hitBuckets[idx];
                  const isHit = Boolean(hitTs && Date.now() - hitTs < 480);
                  const fontSize = rows >= 14 ? 9.5 : rows >= 11 ? 11 : 12.5;
                  return (
                    <div
                      key={`${rows}-${idx}-${hitTs || 0}`}
                      className={`pl-bucket tier-${tier} ${isHit ? 'hit' : ''}`}
                      style={{ width: Math.max(20, geom.u - 3), fontSize }}
                      onMouseEnter={() => setHoveredBucket(idx)}
                      onMouseLeave={() => setHoveredBucket(null)}
                    >
                      <span>{formatPlinkoMult(multX100)}</span>
                      {hoveredBucket === idx && (
                        <div className="pl-tooltip">
                          <div className="gold">{formatPlinkoMult(multX100)}</div>
                          <div>Chance: {getPlinkoProb(rows, idx).toFixed(2)}%</div>
                          <div className="green">
                            Win: {formatGems(Math.floor((betAmount * multX100) / 100))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {history.length > 0 && (
              <div className="pl-history">
                {history.slice(0, 6).map((h) => (
                  <div key={h.id} className={`pl-hist-pill tier-${h.tier}`}>
                    {formatPlinkoMult(h.multX100)}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
