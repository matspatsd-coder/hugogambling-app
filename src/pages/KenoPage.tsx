import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound, synthKenoPick, synthKenoHit, synthKenoMiss } from '../utils/sound';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';

type KenoRisk = 'low' | 'medium' | 'high';

// 100% verbatim payout matrix (values * 100) from KenoControls.vue (VT)
const KENO_TABLES: Record<KenoRisk, Record<number, number[]>> = {
  low: {
    1: [0, 380],
    2: [0, 190, 380],
    3: [0, 130, 230, 520],
    4: [0, 100, 170, 320, 670],
    5: [0, 0, 210, 370, 690, 1900],
    6: [0, 0, 150, 270, 450, 860, 2400],
    7: [0, 0, 110, 210, 350, 610, 1500, 3300],
    8: [0, 0, 90, 160, 270, 510, 890, 2200, 3600],
    9: [0, 0, 0, 170, 310, 530, 940, 2300, 3500, 10000],
    10: [0, 0, 0, 130, 230, 420, 720, 1600, 4200, 5700, 21500],
  },
  medium: {
    1: [0, 380],
    2: [0, 170, 510],
    3: [0, 0, 550, 1600],
    4: [0, 0, 260, 840, 2700],
    5: [0, 0, 150, 480, 1400, 4800],
    6: [0, 0, 0, 430, 1300, 4400, 14500],
    7: [0, 0, 0, 250, 760, 2300, 7300, 24000],
    8: [0, 0, 0, 0, 750, 2200, 7100, 24000, 84500],
    9: [0, 0, 0, 0, 430, 1300, 4000, 12500, 48000, 280000],
    10: [0, 0, 0, 0, 270, 810, 2400, 7200, 22000, 71500, 320000],
  },
  high: {
    1: [0, 380],
    2: [0, 0, 1600],
    3: [0, 0, 470, 2500],
    4: [0, 0, 0, 1800, 10000],
    5: [0, 0, 0, 660, 3600, 21000],
    6: [0, 0, 0, 0, 2600, 14500, 83000],
    7: [0, 0, 0, 0, 1000, 6200, 34000, 205000],
    8: [0, 0, 0, 0, 0, 4400, 24500, 145000, 980000],
    9: [0, 0, 0, 0, 0, 1900, 10500, 64500, 380000, 2295000],
    10: [0, 0, 0, 0, 0, 0, 8900, 48500, 265000, 1620000, 5000000],
  },
};

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// Exact hypergeometric probability P(k hits | n picks out of 40, 10 drawn)
function hyperProb(n: number, k: number): number {
  return ((comb(n, k) * comb(40 - n, 10 - k)) / comb(40, 10)) * 100;
}

function fmtKenoMult(x100: number): string {
  const v = x100 / 100;
  if (v === 0) return '0x';
  if (v >= 1000) return `${Math.round(v).toLocaleString()}x`;
  if (v >= 100) return `${Math.round(v)}x`;
  return `${v.toFixed(2).replace(/\.?0+$/, '')}x`;
}

export const KenoPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [modeTab, setModeTab] = useState<'manual' | 'auto'>('manual');
  const [betStr, setBetStr] = useState('1,000');
  const [risk, setRisk] = useState<KenoRisk>('medium');
  const [picks, setPicks] = useState<number[]>([3, 12, 19, 25, 34]);
  const [revealedDrawn, setRevealedDrawn] = useState<number[]>([]);
  const [freshNum, setFreshNum] = useState<number | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [pickingAnim, setPickingAnim] = useState(false);
  const [settledResult, setSettledResult] = useState<{ hits: number; mult: number; payout: number } | null>(null);
  const [hoveredHits, setHoveredHits] = useState<number | null>(null);
  const [autoBets, setAutoBets] = useState('10');
  const [autoRunning, setAutoRunning] = useState(false);
  const autoStopRef = useRef(false);

  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const pickSet = useMemo(() => new Set(picks), [picks]);
  const drawnSet = useMemo(() => new Set(revealedDrawn), [revealedDrawn]);
  const payoutRow = picks.length > 0 ? KENO_TABLES[risk][picks.length] || [] : [];
  const maxMult = payoutRow.length ? payoutRow[payoutRow.length - 1] / 100 : 0;

  function toggleNumber(n: number) {
    if (drawing || pickingAnim || autoRunning) return;
    setSettledResult(null);
    setRevealedDrawn([]);
    if (pickSet.has(n)) {
      setPicks((prev) => prev.filter((x) => x !== n));
      synthKenoPick(false, 0.75);
    } else {
      if (picks.length >= 10) {
        toast('Maximum 10 numbers allowed.', 'info');
        return;
      }
      setPicks((prev) => [...prev, n].sort((a, b) => a - b));
      synthKenoPick(true, 0.8);
    }
  }

  async function autoPick() {
    if (drawing || pickingAnim || autoRunning) return;
    const targetCount = picks.length > 0 ? picks.length : 10;
    const pool = Array.from({ length: 40 }, (_, i) => i + 1);
    const chosen: number[] = [];
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.floor(Math.random() * pool.length);
      chosen.push(pool.splice(idx, 1)[0]);
    }
    setPickingAnim(true);
    setSettledResult(null);
    setRevealedDrawn([]);
    setPicks([]);
    for (let i = 0; i < chosen.length; i++) {
      await new Promise((r) => setTimeout(r, 68));
      const num = chosen[i];
      setPicks((prev) => [...prev, num].sort((a, b) => a - b));
      synthKenoPick(true, 0.75);
    }
    setPickingAnim(false);
  }

  const playRound = useCallback(async (): Promise<boolean> => {
    if (!user) {
      setAuthModalOpen(true);
      return false;
    }
    if (picks.length < 1) {
      toast('Select 1 to 10 numbers first!', 'error');
      return false;
    }
    if (betAmount < 1) {
      toast('Enter a valid bet amount.', 'error');
      return false;
    }

    setDrawing(true);
    setSettledResult(null);
    setRevealedDrawn([]);
    setFreshNum(null);

    try {
      const d = await apiFetch('/api/keno/bet', {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount, risk, picks }),
      });
      setBalanceLocal(d.balanceAfterBet);

      const drawn: number[] = d.game.drawn || [];
      const curPickSet = new Set(picks);
      let hitCount = 0;

      // Exact 110ms staggered reveal with ascending +2 semitone crystal bell synth (Zp) / dull pop (Kp)
      for (let i = 0; i < drawn.length; i++) {
        await new Promise((r) => setTimeout(r, 110));
        const num = drawn[i];
        setFreshNum(num);
        setRevealedDrawn((prev) => [...prev, num]);
        if (curPickSet.has(num)) {
          synthKenoHit(hitCount, 0.9);
          hitCount += 1;
        } else {
          synthKenoMiss(0.7);
        }
      }

      await new Promise((r) => setTimeout(r, 90));
      setFreshNum(null);
      setBalanceLocal(d.balance);
      setSettledResult({
        hits: d.game.hits,
        mult: d.game.multiplier,
        payout: d.game.payout,
      });
      if (d.game.payout > 0) playSound('dp_cash', 0.8);
      setDrawing(false);
      return true;
    } catch (err: any) {
      setDrawing(false);
      toast(err.message, 'error');
      return false;
    }
  }, [user, picks, betAmount, risk, apiFetch, setBalanceLocal, setAuthModalOpen, toast]);

  const runAutoLoop = useCallback(async () => {
    if (!user) return setAuthModalOpen(true);
    const maxN = Math.max(0, Math.floor(Number(autoBets) || 0));
    setAutoRunning(true);
    autoStopRef.current = false;
    let i = 0;
    while (!autoStopRef.current && (maxN === 0 || i < maxN)) {
      const ok = await playRound();
      if (!ok) break;
      i += 1;
      await new Promise((r) => setTimeout(r, 550));
    }
    setAutoRunning(false);
  }, [user, autoBets, playRound, setAuthModalOpen]);

  useEffect(() => {
    return () => {
      autoStopRef.current = true;
    };
  }, []);

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/keno.svg" width={24} height={24} alt="" />
          <h1>KENO</h1>
          <span className="xg-rtp-pill">8×5 GRID · 1–40 · UP TO 50,000x</span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      <div className="xg-layout">
        {/* Left Controls */}
        <div className="xg-controls">
          <div className="xg-tabs">
            <button type="button" className={`xg-tab ${modeTab === 'manual' ? 'active' : ''}`} disabled={autoRunning} onClick={() => setModeTab('manual')}>
              MANUAL
            </button>
            <button type="button" className={`xg-tab ${modeTab === 'auto' ? 'active' : ''}`} disabled={autoRunning} onClick={() => setModeTab('auto')}>
              AUTO BET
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
                disabled={drawing || autoRunning}
                onChange={(e) => setBetStr(e.target.value)}
                onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 1000))}
              />
              <div className="xg-quick-btns">
                <button type="button" className="xg-qbtn" disabled={drawing || autoRunning} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, Math.floor(betAmount / 2))))}>1/2</button>
                <button type="button" className="xg-qbtn" disabled={drawing || autoRunning} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, betAmount * 2)))}>2x</button>
                <button type="button" className="xg-qbtn" disabled={drawing || autoRunning} onClick={() => user && setBetStr(formatGemsInputDisplay(user.balance))}>MAX</button>
              </div>
            </div>
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>RISK LEVEL</span>
              <span>{picks.length} / 10 PICKED</span>
            </div>
            <div className="xg-pill-grid cols-3">
              {(['low', 'medium', 'high'] as KenoRisk[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`xg-pill ${risk === r ? 'active' : ''}`}
                  disabled={drawing || autoRunning}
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

          <div className="xg-pill-grid cols-2">
            <button
              type="button"
              className="bevel-purple"
              style={{ height: 36, fontSize: 12 }}
              disabled={drawing || pickingAnim || autoRunning}
              onClick={() => void autoPick()}
            >
              AUTO PICK
            </button>
            <button
              type="button"
              className="bevel"
              style={{ height: 36, fontSize: 12, fontWeight: 800 }}
              disabled={drawing || pickingAnim || autoRunning}
              onClick={() => {
                setPicks([]);
                setRevealedDrawn([]);
                setSettledResult(null);
                synthKenoPick(false, 0.7);
              }}
            >
              CLEAR
            </button>
          </div>

          {modeTab === 'auto' && (
            <div className="xg-field">
              <div className="xg-label"><span>NUMBER OF ROUNDS (0 = ∞)</span></div>
              <div className="xg-input-row">
                <input type="number" min={0} value={autoBets} disabled={autoRunning} onChange={(e) => setAutoBets(e.target.value)} />
              </div>
            </div>
          )}

          <div className="xg-stat-box">
            <span>MAX PAYOUT ({maxMult >= 1000 ? `${Math.round(maxMult).toLocaleString()}x` : `${maxMult}x`})</span>
            <strong className="gold">
              <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
              {formatGems(Math.floor(betAmount * maxMult))}
            </strong>
          </div>

          {modeTab === 'auto' ? (
            <button
              type="button"
              className={autoRunning ? 'bevel xg-primary-btn' : 'bevel-gold xg-primary-btn'}
              onClick={() => {
                if (autoRunning) autoStopRef.current = true;
                else void runAutoLoop();
              }}
            >
              {autoRunning ? 'STOP AUTO KENO' : 'START AUTO KENO'}
            </button>
          ) : (
            <button
              type="button"
              className="bevel-gold xg-primary-btn"
              disabled={drawing || pickingAnim || picks.length < 1}
              onClick={() => void playRound()}
            >
              {drawing ? 'DRAWING 10 NUMBERS...' : `PLAY KENO (${picks.length} PICKS)`}
            </button>
          )}
        </div>

        {/* Right 8x5 Keno Board + Hypergeometric Multiplier Bar */}
        <div className="xg-stage kn-stage">
          <div className="kn-grid">
            {Array.from({ length: 40 }, (_, idx) => {
              const n = idx + 1;
              const isPicked = pickSet.has(n);
              const isDrawn = drawnSet.has(n);
              const isHit = isPicked && isDrawn;
              const isMiss = !isPicked && isDrawn;
              const isFresh = freshNum === n;
              return (
                <button
                  key={n}
                  type="button"
                  className={`kn-tile ${isHit ? 'hit' : isMiss ? 'miss' : isPicked ? 'picked' : ''} ${
                    isFresh ? 'fresh' : ''
                  }`}
                  onClick={() => toggleNumber(n)}
                >
                  <span>{n}</span>
                </button>
              );
            })}
          </div>

          {/* Payout & Hypergeometric Probability Bar */}
          {picks.length > 0 ? (
            <div className="kn-payout-bar">
              {payoutRow.map((mX100, hitsIdx) => {
                const isActiveWin = settledResult && settledResult.hits === hitsIdx;
                const prob = hyperProb(picks.length, hitsIdx);
                return (
                  <div
                    key={hitsIdx}
                    className={`kn-payout-cell ${isActiveWin ? 'active' : ''} ${mX100 > 0 ? 'has-win' : ''}`}
                    onMouseEnter={() => setHoveredHits(hitsIdx)}
                    onMouseLeave={() => setHoveredHits(null)}
                  >
                    <span className="kn-p-mult">{fmtKenoMult(mX100)}</span>
                    <span className="kn-p-hits">{hitsIdx}×</span>
                    {hoveredHits === hitsIdx && (
                      <div className="pl-tooltip">
                        <div className="gold">{hitsIdx} Hits · {fmtKenoMult(mX100)}</div>
                        <div>Odds: {prob < 0.01 ? prob.toFixed(5) : prob.toFixed(2)}%</div>
                        <div className="green">Win: {formatGems(Math.floor((betAmount * mX100) / 100))}</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="kn-empty-hint">Pick 1 to 10 numbers on the grid (or click AUTO PICK) to view payouts!</div>
          )}

          {settledResult && settledResult.payout > 0 && (
            <div className="xg-win-popup">
              <div className="xg-win-kicker">{settledResult.hits} / {picks.length} HITS!</div>
              <div className="xg-win-mult">{settledResult.mult >= 100 ? `${Math.round(settledResult.mult)}x` : `${settledResult.mult.toFixed(2)}x`}</div>
              <div className="xg-win-amt">
                <img src="/assets/icons/coin.png" width={16} height={16} alt="" />+{formatGems(settledResult.payout)}
              </div>
            </div>
          )}
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
