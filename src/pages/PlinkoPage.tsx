import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound } from '../utils/sound';
import { dlSfx } from '../utils/dlSfx';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';
import './DlGames.css';

const PLINKO_MULTIPLIERS: Record<'low' | 'medium' | 'high', Record<8 | 12 | 16, number[]>> = {
  low: {
    8: [5.8, 2.2, 1.1, 0.93, 0.44, 0.93, 1.1, 2.2, 5.8],
    12: [10, 3.1, 1.6, 1.4, 1.1, 0.92, 0.46, 0.92, 1.1, 1.4, 1.6, 3.1, 10],
    16: [16, 9.1, 2.0, 1.4, 1.4, 1.2, 1.1, 0.91, 0.46, 0.91, 1.1, 1.2, 1.4, 1.4, 2.0, 9.1, 16],
  },
  medium: {
    8: [13, 3.0, 1.3, 0.69, 0.27, 0.69, 1.3, 3.0, 13],
    12: [31, 13, 3.8, 1.8, 1.1, 0.57, 0.25, 0.57, 1.1, 1.8, 3.8, 13, 31],
    16: [108, 40, 9.8, 4.9, 2.9, 1.5, 0.98, 0.49, 0.18, 0.49, 0.98, 1.5, 2.9, 4.9, 9.8, 40, 108],
  },
  high: {
    8: [29, 3.9, 1.5, 0.3, 0.07, 0.3, 1.5, 3.9, 29],
    12: [167, 24, 7.9, 2.0, 0.69, 0.2, 0.06, 0.2, 0.69, 2.0, 7.9, 24, 167],
    16: [979, 127, 25, 8.8, 3.9, 2.0, 0.2, 0.2, 0.07, 0.2, 0.2, 2.0, 3.9, 8.8, 25, 127, 979],
  },
};

const H_GAP = 36;
const V_GAP = 34;

interface ActiveBall {
  id: string;
  path: number[];
  rows: number;
  bucket: number;
  multiplier: number;
  payout: number;
}

const PlinkoBallEl: React.FC<{ ball: ActiveBall }> = ({ ball }) => {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') return;
    const frames: Keyframe[] = [];
    let cx = 0;
    let cy = 28;
    let sum = 0;
    frames.push({ transform: 'translate(0px, -12px) scale(0.85)', easing: 'ease-in' });
    frames.push({ transform: `translate(0px, ${cy}px) scale(1)`, easing: 'ease-out' });

    ball.path.forEach((dir, r) => {
      sum += dir;
      const nx = (2 * sum - (r + 1)) * (H_GAP / 2);
      const isLast = r === ball.rows - 1;
      const ny = isLast ? ball.rows * V_GAP + 46 : (r + 1) * V_GAP + 28;
      const mx = (cx + nx) / 2;
      const my = cy - 13;
      frames.push({ transform: `translate(${mx}px, ${my}px) scale(1.04)`, easing: 'ease-in' });
      frames.push({ transform: `translate(${nx}px, ${ny}px) scale(${isLast ? 0.92 : 1})`, easing: 'ease-out' });
      cx = nx;
      cy = ny;
    });

    const anim = el.animate(frames, {
      duration: ball.rows * 145,
      fill: 'forwards',
    });
    return () => anim.cancel();
  }, [ball]);

  return <div ref={ref} className="pk2-ball" />;
};

const slotTier = (m: number) => (m >= 10 ? 'rose' : m >= 2 ? 'amber' : m >= 1 ? 'green' : 'low');

export const PlinkoPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [betStr, setBetStr] = useState('100,000');
  const [rows, setRows] = useState<8 | 12 | 16>(12);
  const [risk, setRisk] = useState<'low' | 'medium' | 'high'>('medium');
  const [balls, setBalls] = useState<ActiveBall[]>([]);
  const [hitSlot, setHitSlot] = useState<{ idx: number; key: number } | null>(null);
  const [lastWin, setLastWin] = useState<{ amount: number; mult: number } | null>(null);
  const [history, setHistory] = useState<{ id: string; mult: number }[]>([]);
  const [lastHash, setLastHash] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const [wrapW, setWrapW] = useState(640);
  const autoStopRef = useRef(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      autoStopRef.current = true;
    };
  }, []);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const on = () => {
      if (el.clientWidth) setWrapW(el.clientWidth);
    };
    on();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const mults = PLINKO_MULTIPLIERS[risk][rows];
  const maxMult = mults[0];

  const dropBall = useCallback(async (): Promise<boolean> => {
    if (!user) {
      setAuthModalOpen(true);
      return false;
    }
    if (betAmount < 10) {
      dlSfx.error();
      toast('Minimum bet is 10 Gems.', 'error');
      return false;
    }

    try {
      const data = await apiFetch('/api/plinko/bet', {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount, rows, risk }),
      });
      if (typeof data.balanceAfterBet === 'number') setBalanceLocal(data.balanceAfterBet);
      const g = data.game;
      const newBall: ActiveBall = {
        id: `${g.id}_${Date.now()}_${Math.random()}`,
        path: g.path,
        rows: g.rows,
        bucket: g.bucket,
        multiplier: g.multiplier,
        payout: g.payout,
      };
      setBalls((prev) => [...prev, newBall]);

      const stepMs = 145;
      const totalMs = g.rows * stepMs;
      for (let i = 0; i <= g.rows; i += 1) {
        setTimeout(() => {
          if (aliveRef.current) playSound('reel_tick');
        }, i * stepMs);
      }

      setTimeout(() => {
        if (!aliveRef.current) return;
        setHitSlot({ idx: g.bucket, key: Date.now() + Math.random() });
        setLastWin({ amount: g.payout, mult: g.multiplier });
        setLastHash(g.hash || '');
        setHistory((prev) => [{ id: newBall.id, mult: g.multiplier }, ...prev].slice(0, 12));
        if (typeof data.balance === 'number') setBalanceLocal(data.balance);
        if (g.multiplier >= 10) dlSfx.win(1.6);
        else if (g.multiplier >= 2) dlSfx.limboLand(true);
        setTimeout(() => {
          if (aliveRef.current) setBalls((prev) => prev.filter((b) => b.id !== newBall.id));
        }, 420);
      }, totalMs);

      return true;
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
      return false;
    }
  }, [user, betAmount, rows, risk, apiFetch, setBalanceLocal, toast, setAuthModalOpen]);

  const toggleAuto = async () => {
    if (autoRunning) {
      autoStopRef.current = true;
      return;
    }
    autoStopRef.current = false;
    setAutoRunning(true);
    for (let i = 0; i < 40; i += 1) {
      if (autoStopRef.current || !aliveRef.current) break;
      const ok = await dropBall();
      if (!ok) break;
      await new Promise((r) => setTimeout(r, 240));
    }
    if (aliveRef.current) setAutoRunning(false);
  };

  const boardW = (rows + 1) * H_GAP + 20;
  const slotsTop = rows * V_GAP + 46;
  const boardH = slotsTop + 36;
  const maxBoardH = 490;
  const scale = Math.max(0.45, Math.min(1.12, (wrapW - 36) / boardW, maxBoardH / boardH));
  const scaledH = Math.ceil(boardH * scale);

  return (
    <div className="xg-page dlp-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/plinko.svg" width={26} height={26} alt="" />
          <h1>PLINKO</h1>
          <span className="xg-rtp-pill">95% RTP · UP TO {maxMult}x · MULTI-BALL</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
            PROVABLY FAIR
          </Link>
        </div>
      </div>

      <div className="dlp-grid">
        {/* Left Clean HugoGambling Panel */}
        <div className="dlp-panel">
          <div className="dlp-panel-top">
            <div className="ck-ref-bet-block">
              <div className="ck-ref-bet-head">
                <span className="ck-ref-bet-lbl">Bet Amount</span>
                {user && (
                  <button
                    type="button"
                    className="ck-ref-max-link"
                    onClick={() => setBetStr(formatGemsInputDisplay(Math.floor(user.balance)))}
                  >
                    MAX: {formatGems(user.balance)}
                  </button>
                )}
              </div>
              <div className="ck-ref-input-bar">
                <div className="ck-ref-input-left">
                  <img src="/assets/icons/coin.png" width={20} height={20} alt="Gems" />
                  <input
                    value={betStr}
                    onChange={(e) => setBetStr(e.target.value)}
                    onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 100000))}
                  />
                </div>
                <button type="button" className="ck-ref-seg-btn" onClick={() => setBetStr(formatGemsInputDisplay(betAmount + 100_000))}>
                  +100K
                </button>
                <button type="button" className="ck-ref-seg-btn" onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, Math.floor(betAmount / 2))))}>
                  1/2
                </button>
                <button type="button" className="ck-ref-seg-btn" onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, betAmount * 2)))}>
                  2x
                </button>
              </div>
            </div>

            <div className="pk2-ctl-group">
              <label>RISK LEVEL</label>
              <div className="pk2-seg-3">
                {(['low', 'medium', 'high'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={risk === r ? 'active' : ''}
                    disabled={balls.length > 0}
                    onClick={() => {
                      dlSfx.click();
                      setRisk(r);
                    }}
                  >
                    {r.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="pk2-ctl-group">
              <label>ROWS</label>
              <div className="pk2-seg-3">
                {([8, 12, 16] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={rows === n ? 'active' : ''}
                    disabled={balls.length > 0}
                    onClick={() => {
                      dlSfx.click();
                      setRows(n);
                    }}
                  >
                    {n} ROWS
                  </button>
                ))}
              </div>
            </div>

            <div className="dlp-pot-card mn-gold-bg">
              <div className="dlp-pot-row">
                <span>MAX POSSIBLE WIN</span>
                <span className="dlp-rtp-chip">{maxMult}x</span>
              </div>
              <div className="dlp-pot-val">
                <img src="/assets/icons/coin.png" width={18} height={18} alt="" />
                <strong>{formatGems(Math.floor(betAmount * maxMult))}</strong>
              </div>
            </div>
          </div>

          <div className="dlp-panel-actions">
            <button
              type="button"
              className="bevel-gold dlp-cta-main"
              disabled={betAmount < 10}
              onClick={() => void dropBall()}
            >
              ⚡ DROP BALL
            </button>
            <button
              type="button"
              className={autoRunning ? 'rr-btn-shoot' : 'bevel-purple dlp-cta-sub'}
              style={autoRunning ? { height: 44 } : undefined}
              disabled={betAmount < 10 && !autoRunning}
              onClick={() => void toggleAuto()}
            >
              {autoRunning ? '■ STOP AUTO DROP' : 'AUTO DROP (40 BALLS)'}
            </button>
          </div>
        </div>

        {/* Right Pyramid Board Stage */}
        <div ref={wrapRef} className="dlp-stage pk2-stage">
          <div className="pk2-top-hud">
            <div>
              {lastWin ? (
                <div className={`pk2-last-pill ${lastWin.mult >= 2 ? 'win' : ''}`}>
                  <span>LAST DROP:</span>
                  <strong>{lastWin.mult}x</strong>
                  <span style={{ opacity: 0.85 }}>({formatGems(lastWin.amount)} Gems)</span>
                </div>
              ) : (
                <span style={{ fontSize: 12, fontWeight: 800, color: '#8f86cc' }}>
                  Drop multiple balls rapidly · Up to {maxMult}x
                </span>
              )}
            </div>
            <div className="pk2-hist-row">
              {history.slice(0, 8).map((h) => (
                <span key={h.id} className={`pk2-slot-chip tier-${slotTier(h.mult)}`}>
                  {h.mult}x
                </span>
              ))}
            </div>
          </div>

          <div className="pk2-board-center" style={{ height: scaledH + 20, minHeight: scaledH + 20 }}>
            <div
              className="pk2-board-scaled"
              style={{
                width: boardW,
                height: boardH,
                transform: `scale(${scale})`,
              }}
            >
              {/* Pins */}
              {Array.from({ length: rows }, (_, r) =>
                Array.from({ length: r + 1 }, (__, i) => {
                  const xPos = (2 * i - r) * (H_GAP / 2);
                  return (
                    <div
                      key={`pin-${r}-${i}`}
                      className="pk2-pin"
                      style={{ left: `calc(50% + ${xPos}px)`, top: r * V_GAP + 28 }}
                    />
                  );
                })
              )}

              {/* Multiplier Slots */}
              {mults.map((m, i) => {
                const xPos = (2 * i - rows) * (H_GAP / 2);
                const isHit = hitSlot?.idx === i;
                return (
                  <div
                    key={`slot-${rows}-${risk}-${i}-${isHit ? hitSlot?.key : 0}`}
                    className={`pk2-slot tier-${slotTier(m)} ${isHit ? 'hit' : ''}`}
                    style={{
                      width: H_GAP - 4,
                      left: `calc(50% + ${xPos}px)`,
                      top: slotsTop,
                      fontSize: rows === 16 && m >= 100 ? 9.5 : 11,
                    }}
                  >
                    {m}x
                  </div>
                );
              })}

              {/* Animated Multi-Balls */}
              {balls.map((b) => (
                <PlinkoBallEl key={b.id} ball={b} />
              ))}
            </div>
          </div>

          {lastHash && (
            <div style={{ fontSize: 10.5, color: '#7e76b8', fontFamily: 'monospace', textAlign: 'center' }}>
              FAIR HASH: {lastHash.slice(0, 40)}…
            </div>
          )}
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};

export default PlinkoPage;
