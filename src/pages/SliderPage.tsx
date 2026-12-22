import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound, synthSoftLose } from '../utils/sound';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';

const SCALE = 10000;
const RTP_BP = 9500;
const MIN_CH = 10;   // 0.10%
const MAX_CH = 8900; // 89.00%

export const SliderPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [modeTab, setModeTab] = useState<'manual' | 'auto'>('manual');
  const [betStr, setBetStr] = useState('1,000');
  const [mode, setMode] = useState<'over' | 'under'>('over');
  const [target, setTarget] = useState<number>(5050); // 50.50
  const [rolling, setRolling] = useState(false);
  const [markerPos, setMarkerPos] = useState<number | null>(null);
  const [markerWon, setMarkerWon] = useState<boolean | null>(null);
  const [history, setHistory] = useState<Array<{ id: string; outcome: number; won: boolean }>>([]);
  const [autoBets, setAutoBets] = useState('15');
  const [autoRunning, setAutoRunning] = useState(false);

  const markerRef = useRef<number>(5000);
  const autoStopRef = useRef(false);

  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const chance = Math.max(MIN_CH, Math.min(MAX_CH, mode === 'over' ? SCALE - target : target));
  const multX10000 = Math.floor((RTP_BP * SCALE) / chance);
  const multDec = multX10000 / 10000;
  const payout = Math.floor((betAmount * multX10000) / 10000);
  const profitOnWin = Math.max(0, payout - betAmount);

  const clampTarget = (t: number, m: 'over' | 'under') => {
    if (m === 'under') return Math.max(MIN_CH, Math.min(MAX_CH, Math.round(t)));
    return Math.max(SCALE - MAX_CH, Math.min(SCALE - MIN_CH, Math.round(t)));
  };

  const flipMode = () => {
    const nextMode = mode === 'over' ? 'under' : 'over';
    setMode(nextMode);
    setTarget(clampTarget(SCALE - target, nextMode));
    playSound('click', 0.35);
  };

  const animateMarker = useCallback((toOutcome: number, won: boolean, fast: boolean): Promise<void> => {
    return new Promise((resolve) => {
      const fromPos = markerRef.current;
      const start = performance.now();
      const dur = fast ? 320 : 520;
      setMarkerWon(null);

      const step = (now: number) => {
        const p = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - p, 3); // Exact Cubic Ease-Out
        const cur = fromPos + (toOutcome - fromPos) * eased;
        markerRef.current = cur;
        setMarkerPos(cur);
        if (p < 1) {
          requestAnimationFrame(step);
        } else {
          markerRef.current = toOutcome;
          setMarkerPos(toOutcome);
          setMarkerWon(won);
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
  }, []);

  const rollOnce = useCallback(
    async (isAuto = false): Promise<boolean> => {
      if (!user) {
        setAuthModalOpen(true);
        return false;
      }
      if (betAmount < 1) {
        toast('Enter a valid bet amount.', 'error');
        return false;
      }
      setRolling(true);
      try {
        const d = await apiFetch('/api/slider/bet', {
          method: 'POST',
          body: JSON.stringify({ amount: betAmount, target, mode }),
        });
        setBalanceLocal(d.balanceAfterBet);
        await animateMarker(d.game.outcome, d.game.won, isAuto);
        setBalanceLocal(d.balance);
        setHistory((prev) => [{ id: d.game.id, outcome: d.game.outcome, won: d.game.won }, ...prev.slice(0, 9)]);
        if (d.game.won) playSound('dp_cash', 0.75);
        else synthSoftLose(0.75);
        return true;
      } catch (err: any) {
        toast(err.message, 'error');
        return false;
      } finally {
        setRolling(false);
      }
    },
    [user, betAmount, target, mode, apiFetch, setBalanceLocal, animateMarker, setAuthModalOpen, toast]
  );

  const runAutoLoop = useCallback(async () => {
    if (!user) return setAuthModalOpen(true);
    const maxN = Math.max(0, Math.floor(Number(autoBets) || 0));
    setAutoRunning(true);
    autoStopRef.current = false;
    let i = 0;
    while (!autoStopRef.current && (maxN === 0 || i < maxN)) {
      const ok = await rollOnce(true);
      if (!ok) break;
      i += 1;
      await new Promise((r) => setTimeout(r, 380));
    }
    setAutoRunning(false);
  }, [user, autoBets, rollOnce, setAuthModalOpen]);

  useEffect(() => {
    return () => {
      autoStopRef.current = true;
    };
  }, []);

  const pct = (target / 100).toFixed(2) + '%';
  const trackBg =
    mode === 'over'
      ? `linear-gradient(90deg, #ff5141 ${pct}, #59e878 ${pct})`
      : `linear-gradient(90deg, #59e878 ${pct}, #ff5141 ${pct})`;

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/slider.svg" width={24} height={24} alt="" />
          <h1>SLIDER</h1>
          <span className="xg-rtp-pill">95% RTP · 0.00 – 100.00</span>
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
              AUTO ROLL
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

          {modeTab === 'auto' && (
            <div className="xg-field">
              <div className="xg-label">
                <span>NUMBER OF ROLLS (0 = ∞)</span>
              </div>
              <div className="xg-input-row">
                <input type="number" min={0} value={autoBets} disabled={autoRunning} onChange={(e) => setAutoBets(e.target.value)} />
              </div>
            </div>
          )}

          <div className="xg-stat-box">
            <span>PROFIT ON WIN</span>
            <strong className="green">
              <img src="/assets/icons/coin.png" width={14} height={14} alt="" />+{formatGems(profitOnWin)}
            </strong>
          </div>

          <div className="xg-stat-box">
            <span>TOTAL PAYOUT</span>
            <strong className="gold">
              <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
              {formatGems(payout)}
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
              {autoRunning ? 'STOP AUTO ROLL' : 'START AUTO ROLL'}
            </button>
          ) : (
            <button
              type="button"
              className="bevel-gold xg-primary-btn"
              disabled={rolling}
              onClick={() => void rollOnce(false)}
            >
              {rolling ? 'ROLLING...' : `ROLL ${mode.toUpperCase()} ${(target / 100).toFixed(2)}`}
            </button>
          )}
        </div>

        {/* Right Dual-Color Slider Stage */}
        <div className="xg-stage sl-stage">
          <div className="sl-history">
            {history.length === 0 ? (
              <span className="xg-chip">Roll history appears here</span>
            ) : (
              history.map((h) => (
                <span key={h.id} className={`sl-hist-pill ${h.won ? 'won' : 'lost'}`}>
                  {(h.outcome / 100).toFixed(2)}
                </span>
              ))
            )}
          </div>

          <div className="sl-track-zone">
            <div className="sl-track-outer">
              {markerPos !== null && (
                <div
                  className={`sl-marker ${markerWon === true ? 'won' : markerWon === false ? 'lost' : ''}`}
                  style={{ left: `${(markerPos / 100).toFixed(2)}%` }}
                >
                  <span>{(Math.round(markerPos) / 100).toFixed(2)}</span>
                </div>
              )}

              <div className="sl-track-bar" style={{ background: trackBg }} />

              <input
                type="range"
                min={mode === 'under' ? MIN_CH : SCALE - MAX_CH}
                max={mode === 'under' ? MAX_CH : SCALE - MIN_CH}
                step={1}
                value={target}
                disabled={rolling || autoRunning}
                onChange={(e) => setTarget(clampTarget(Number(e.target.value), mode))}
                className="sl-range-input"
              />
            </div>

            <div className="sl-ticks">
              {[0, 25, 50, 75, 100].map((v) => (
                <span key={v}>{v}</span>
              ))}
            </div>
          </div>

          {/* 3 Bidirectionally Coupled Fields */}
          <div className="sl-fields">
            <div className="xg-field">
              <div className="xg-label"><span>MULTIPLIER</span></div>
              <div className="xg-input-row">
                <input
                  type="number"
                  step="0.05"
                  min="1.07"
                  max="950"
                  disabled={rolling || autoRunning}
                  value={Number(multDec.toFixed(4))}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    if (m >= 1.06 && m <= 950) {
                      const nextCh = Math.max(MIN_CH, Math.min(MAX_CH, Math.round(RTP_BP / m)));
                      setTarget(mode === 'over' ? SCALE - nextCh : nextCh);
                    }
                  }}
                />
                <span className="gold bold">x</span>
              </div>
            </div>

            <div className="xg-field">
              <div className="xg-label">
                <span>{mode === 'over' ? 'ROLL OVER' : 'ROLL UNDER'}</span>
                <button
                  type="button"
                  className="sl-flip-btn"
                  disabled={rolling || autoRunning}
                  onClick={flipMode}
                >
                  ⇄ FLIP
                </button>
              </div>
              <div className="xg-input-row">
                <input
                  type="number"
                  step="0.5"
                  disabled={rolling || autoRunning}
                  value={Number((target / 100).toFixed(2))}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) setTarget(clampTarget(val * 100, mode));
                  }}
                />
                <span className="gold bold">#</span>
              </div>
            </div>

            <div className="xg-field">
              <div className="xg-label"><span>WIN CHANCE</span></div>
              <div className="xg-input-row">
                <input
                  type="number"
                  step="0.5"
                  min="0.1"
                  max="89"
                  disabled={rolling || autoRunning}
                  value={Number((chance / 100).toFixed(2))}
                  onChange={(e) => {
                    const c = Number(e.target.value);
                    if (c >= 0.1 && c <= 89) {
                      const nextCh = Math.round(c * 100);
                      setTarget(mode === 'over' ? SCALE - nextCh : nextCh);
                    }
                  }}
                />
                <span className="green bold">%</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
