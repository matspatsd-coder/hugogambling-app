import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { dlSfx } from '../utils/dlSfx';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';
import './DlGames.css';

const RTP_PCT = 94;
const MIN_M = 1.1;
const MAX_M = 1000;
const PRESETS = [1.5, 2, 3, 5, 10, 100];
const SLIDER_MAX = 1000;
const R = 120;
const C = 2 * Math.PI * R;

const toSlider = (m: number) => Math.round((Math.log(m / MIN_M) / Math.log(MAX_M / MIN_M)) * SLIDER_MAX);
const fromSlider = (s: number) => Math.round(MIN_M * Math.pow(MAX_M / MIN_M, s / SLIDER_MAX) * 100) / 100;
const multOk = (m: number) => Number.isFinite(m) && m >= MIN_M - 1e-9 && m <= MAX_M + 1e-9;
const pctTxt = (p: number) => (p >= 10 ? p.toFixed(2) : p >= 1 ? p.toFixed(3) : p.toFixed(4));
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3.6);

interface UpOutcome {
  id: string;
  win: boolean;
  mult: number;
  pay: number;
  bet: number;
  roll: number;
  chance: number;
  hash?: string;
}

export const UpgraderPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [mode, setMode] = useState<'manual' | 'auto'>('manual');
  const [betStr, setBetStr] = useState('100,000');
  const [multText, setMultText] = useState('2.00');
  const [chanceText, setChanceText] = useState(pctTxt(RTP_PCT / 2));
  const [spinning, setSpinning] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoCount, setAutoCount] = useState('20');
  const [autoDone, setAutoDone] = useState(0);
  const [res, setRes] = useState<UpOutcome | null>(null);
  const [recent, setRecent] = useState<UpOutcome[]>([]);

  const needleRef = useRef<SVGGElement>(null);
  const angleRef = useRef(0);
  const busyRef = useRef(false);
  const autoStopRef = useRef(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      autoStopRef.current = true;
    };
  }, []);

  const mult = useMemo(() => {
    const v = parseFloat(String(multText).replace(',', '.'));
    return Number.isFinite(v) ? v : NaN;
  }, [multText]);
  const ok = multOk(mult);
  const m2 = ok ? Math.round(mult * 100) / 100 : NaN;
  const chance = ok ? RTP_PCT / m2 : 0;
  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const payout = ok && betAmount > 0 ? Math.floor((betAmount * Math.round(m2 * 100)) / 100) : 0;

  const setMult = (m: number, fromChance = false) => {
    const r = Math.round(m * 100) / 100;
    const v = Math.min(MAX_M, Math.max(MIN_M, r));
    if (res && v !== m2) setRes(null);
    setMultText(v.toFixed(2));
    if (!fromChance || v !== r) setChanceText(pctTxt(RTP_PCT / v));
  };

  const onChance = (txt: string) => {
    setChanceText(txt);
    const p = parseFloat(String(txt).replace(',', '.'));
    if (Number.isFinite(p) && p > 0) setMult(RTP_PCT / p, true);
  };

  const placeNeedle = (deg: number) => {
    angleRef.current = deg;
    if (needleRef.current) needleRef.current.style.transform = `rotate(${deg}deg)`;
  };

  const spinTo = (finalDeg: number, fast: boolean) =>
    new Promise<void>((resolve) => {
      const from = angleRef.current;
      const base = ((from % 360) + 360) % 360;
      let delta = (((finalDeg - base) % 360) + 360) % 360;
      delta += 360 * (fast ? 2 : 5);
      const dur = fast ? 1100 : 2850;
      const t0 = performance.now();
      let lastTick = Math.floor(from / 15);
      let lastAt = t0;
      const step = (now: number) => {
        if (!aliveRef.current) {
          resolve();
          return;
        }
        const t = Math.min(1, (now - t0) / dur);
        const a = from + delta * easeOut(t);
        placeNeedle(a);
        const tick = Math.floor(a / 15);
        if (tick !== lastTick) {
          lastTick = tick;
          const sp = Math.min(2, 15 / Math.max(1, now - lastAt));
          lastAt = now;
          if (!fast || tick % 3 === 0) dlSfx.wheelTick(sp);
        }
        if (t < 1) requestAnimationFrame(step);
        else {
          placeNeedle(((angleRef.current % 360) + 360) % 360);
          resolve();
        }
      };
      requestAnimationFrame(step);
    });

  const runSpin = useCallback(
    async (fast: boolean): Promise<boolean> => {
      if (!user) {
        setAuthModalOpen(true);
        return false;
      }
      if (!ok) {
        dlSfx.error();
        toast(`Multiplier must be between ${MIN_M.toFixed(2)}x and ${MAX_M}x.`, 'error');
        return false;
      }
      if (betAmount < 10) {
        dlSfx.error();
        toast('Minimum bet is 10 Gems.', 'error');
        return false;
      }
      if (busyRef.current) return false;

      busyRef.current = true;
      setSpinning(true);
      setRes(null);
      dlSfx.chip();

      try {
        const data = await apiFetch('/api/upgrader-v2/play', {
          method: 'POST',
          body: JSON.stringify({ amount: betAmount, multiplier: m2 }),
        });
        if (typeof data.balanceAfterBet === 'number') setBalanceLocal(data.balanceAfterBet);
        const roll = Number(data.roll);
        const ch = Number(data.chance);
        const out: UpOutcome = {
          id: data.game_id || `${Date.now()}`,
          win: Boolean(data.win),
          mult: Number(data.multiplier),
          pay: Number(data.win_amount) || 0,
          bet: betAmount,
          roll,
          chance: ch,
          hash: data.server_seed_hash,
        };
        await spinTo(-ch * 180 + roll * 360, fast);
        if (!aliveRef.current) return false;
        dlSfx.wheelStop();
        if (typeof data.balance === 'number') setBalanceLocal(data.balance);
        setTimeout(() => {
          if (out.win) (fast ? dlSfx.limboLand(true) : dlSfx.upgrade());
          else dlSfx.lose();
        }, 55);
        setRes(out);
        setRecent((prev) => [out, ...prev].slice(0, 14));
        return true;
      } catch (err: any) {
        dlSfx.error();
        toast(err.message, 'error');
        return false;
      } finally {
        busyRef.current = false;
        if (aliveRef.current) setSpinning(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, ok, betAmount, m2, apiFetch, setBalanceLocal, toast, setAuthModalOpen]
  );

  const startAuto = async () => {
    const total = Math.max(1, Math.min(200, parseInt(autoCount, 10) || 10));
    autoStopRef.current = false;
    setAutoRunning(true);
    setAutoDone(0);
    for (let i = 0; i < total; i += 1) {
      if (autoStopRef.current || !aliveRef.current) break;
      const good = await runSpin(true);
      if (!good) break;
      setAutoDone(i + 1);
      await new Promise((r) => setTimeout(r, 260));
    }
    if (aliveRef.current) setAutoRunning(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || mode !== 'manual') return;
      const tag = (e.target as HTMLElement)?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      e.preventDefault();
      void runSpin(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, runSpin]);

  const locked = spinning || autoRunning;
  const arc = ok ? Math.min(1, chance / 100) : 0;
  const state = res ? (res.win ? 'win' : 'lose') : spinning ? 'spin' : 'idle';
  const ticks = useMemo(() => Array.from({ length: 60 }, (_, i) => i), []);

  return (
    <div className="xg-page dlp-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/upgrader.svg" width={26} height={26} alt="" />
          <h1>UPGRADER</h1>
          <span className="xg-rtp-pill">94% RTP · UP TO 1,000x · 60-TICK WHEEL</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
            PROVABLY FAIR
          </Link>
        </div>
      </div>

      <div className="dlp-grid">
        {/* Left Clean Controls */}
        <div className="dlp-panel">
          <div className="dlp-panel-top">
            <div className="up2-mode-tabs">
              <button
                type="button"
                className={mode === 'manual' ? 'active' : ''}
                disabled={locked}
                onClick={() => setMode('manual')}
              >
                MANUAL
              </button>
              <button
                type="button"
                className={mode === 'auto' ? 'active' : ''}
                disabled={locked}
                onClick={() => setMode('auto')}
              >
                AUTO BET
              </button>
            </div>

            <div className="ck-ref-bet-block">
              <div className="ck-ref-bet-head">
                <span className="ck-ref-bet-lbl">Bet Amount</span>
                {user && (
                  <button
                    type="button"
                    className="ck-ref-max-link"
                    disabled={locked}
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
                    disabled={locked}
                    onChange={(e) => setBetStr(e.target.value)}
                    onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 100000))}
                  />
                </div>
                <button type="button" className="ck-ref-seg-btn" disabled={locked} onClick={() => setBetStr(formatGemsInputDisplay(betAmount + 100_000))}>
                  +100K
                </button>
                <button type="button" className="ck-ref-seg-btn" disabled={locked} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, Math.floor(betAmount / 2))))}>
                  1/2
                </button>
                <button type="button" className="ck-ref-seg-btn" disabled={locked} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, betAmount * 2)))}>
                  2x
                </button>
              </div>
            </div>

            {/* Multiplier & Chance Inputs */}
            <div className="up2-dual-inputs">
              <div className="up2-field">
                <label>MULTIPLIER</label>
                <div className={`up2-inp-box ${ok ? '' : 'err'}`}>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={multText}
                    disabled={locked}
                    onChange={(e) => {
                      const t = e.target.value.replace(/[^0-9.,]/g, '');
                      if (res && t !== multText) setRes(null);
                      setMultText(t);
                      const v = parseFloat(t.replace(',', '.'));
                      if (multOk(v)) setChanceText(pctTxt(RTP_PCT / (Math.round(v * 100) / 100)));
                    }}
                    onBlur={() => {
                      if (ok) setMult(m2);
                    }}
                  />
                  <span>x</span>
                </div>
              </div>
              <div className="up2-field">
                <label>WIN CHANCE</label>
                <div className="up2-inp-box">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={chanceText}
                    disabled={locked}
                    onChange={(e) => onChance(e.target.value.replace(/[^0-9.,]/g, ''))}
                    onBlur={() => {
                      if (ok) setChanceText(pctTxt(chance));
                    }}
                  />
                  <span>%</span>
                </div>
              </div>
            </div>

            {/* Logarithmic Slider */}
            <div className="up2-slider-wrap">
              <input
                type="range"
                min={0}
                max={SLIDER_MAX}
                step={1}
                value={ok ? toSlider(m2) : 0}
                disabled={locked}
                onChange={(e) => setMult(fromSlider(Number(e.target.value)))}
                className="up2-range"
                style={{ '--p': `${ok ? (toSlider(m2) / SLIDER_MAX) * 100 : 0}%` } as React.CSSProperties}
              />
              <div className="up2-presets">
                {PRESETS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={locked}
                    className={Math.abs(m2 - v) < 1e-6 ? 'active' : ''}
                    onClick={() => {
                      dlSfx.click();
                      setMult(v);
                    }}
                  >
                    {v}x
                  </button>
                ))}
              </div>
            </div>

            {mode === 'auto' && (
              <div className="up2-field">
                <label>NUMBER OF SPINS {autoRunning ? `(${autoDone}/${autoCount})` : ''}</label>
                <div className="up2-inp-box">
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={autoCount}
                    disabled={locked}
                    onChange={(e) => setAutoCount(e.target.value)}
                  />
                  <span>#</span>
                </div>
              </div>
            )}

            <div className="dlp-pot-card mn-gold-bg">
              <div className="dlp-pot-row">
                <span>PAYOUT ON UPGRADE</span>
                <span className="dlp-rtp-chip">{ok ? `${m2.toFixed(2)}x` : '—'}</span>
              </div>
              <div className="dlp-pot-val">
                <img src="/assets/icons/coin.png" width={18} height={18} alt="" />
                <strong>{formatGems(payout)}</strong>
              </div>
            </div>
          </div>

          <div className="dlp-panel-actions">
            {mode === 'manual' ? (
              <button
                type="button"
                className="bevel-gold dlp-cta-main"
                disabled={locked || !ok || betAmount < 10}
                onClick={() => void runSpin(false)}
              >
                {spinning ? 'UPGRADING…' : '⚡ UPGRADE NOW'}
              </button>
            ) : autoRunning ? (
              <button
                type="button"
                className="rr-btn-shoot"
                style={{ height: 48 }}
                onClick={() => {
                  autoStopRef.current = true;
                  dlSfx.click();
                }}
              >
                <strong>■ STOP AUTO BET</strong>
              </button>
            ) : (
              <button
                type="button"
                className="bevel-purple dlp-cta-main"
                disabled={locked || !ok || betAmount < 10}
                onClick={() => void startAuto()}
              >
                ▶ START AUTO UPGRADE
              </button>
            )}
          </div>
        </div>

        {/* Right 60-Tick SVG Wheel Stage */}
        <div className="dlp-stage up2-stage">
          <div className="up2-history-bar">
            <span className="up2-hist-lbl">RECENT</span>
            <div className="up2-hist-pills">
              {recent.length === 0 ? (
                <span style={{ fontSize: 11, color: '#6f67a8', fontWeight: 700 }}>Spin the wheel to start</span>
              ) : (
                recent.slice(0, 10).map((r) => (
                  <span key={r.id} className={`up2-hist-pill ${r.win ? 'win' : 'lose'}`}>
                    {r.mult.toFixed(2)}x
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="up2-wheel-center">
            <div className={`up2-wheel up2-wheel--${state}`}>
              <svg viewBox="-150 -150 300 300" className="up2-wheel-svg" aria-hidden="true">
                <defs>
                  <linearGradient id="up2ArcGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#59e878" />
                    <stop offset="100%" stopColor="#16a34a" />
                  </linearGradient>
                </defs>
                <circle r={R} className="up2-wheel-track" />
                {ticks.map((i) => {
                  const a = (i * 6 * Math.PI) / 180;
                  const big = i % 5 === 0;
                  const r1 = R + 14;
                  const r2 = R + (big ? 23 : 18);
                  return (
                    <line
                      key={i}
                      x1={Math.sin(a) * r1}
                      y1={-Math.cos(a) * r1}
                      x2={Math.sin(a) * r2}
                      y2={-Math.cos(a) * r2}
                      className={big ? 'up2-tick big' : 'up2-tick'}
                    />
                  );
                })}
                {arc > 0 && (
                  <circle
                    r={R}
                    className="up2-wheel-arc"
                    stroke="url(#up2ArcGrad)"
                    strokeDasharray={`${Math.max(0.5, arc * C)} ${C}`}
                    transform={`rotate(${-90 - arc * 180})`}
                  />
                )}
                <g ref={needleRef} className="up2-needle" style={{ transform: `rotate(${angleRef.current}deg)` }}>
                  <line x1="0" y1="0" x2="0" y2={-(R - 6)} className="up2-needle-line" />
                  <path d={`M0 ${-(R + 10)} L-9 ${-(R - 9)} L9 ${-(R - 9)} Z`} className="up2-needle-head" />
                  <circle r="9" className="up2-needle-hub" />
                </g>
              </svg>

              <div className="up2-center-readout">
                {res ? (
                  <>
                    <span className={`up2-res-title ${res.win ? 'win' : 'lose'}`}>
                      {res.win ? 'UPGRADED!' : 'FAILED'}
                    </span>
                    <div className={`up2-res-val ${res.win ? 'win' : 'lose'}`}>
                      <img src="/assets/icons/coin.png" width={18} height={18} alt="" />
                      <strong>{res.win ? `+${formatGems(res.pay)}` : `-${formatGems(res.bet)}`}</strong>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="up2-chance-big">{ok ? `${pctTxt(chance)}%` : '—'}</span>
                    <span className="up2-chance-sub">WIN CHANCE</span>
                    {betAmount > 0 && ok && (
                      <span className="up2-preview-jump">
                        {formatGems(betAmount)} → <strong className="green">{formatGems(payout)}</strong>
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="up2-hotkey-tip">PRESS SPACE TO UPGRADE</div>
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};

export default UpgraderPage;
