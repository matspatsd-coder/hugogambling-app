import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { dlSfx } from '../utils/dlSfx';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';
import './DlGames.css';

const GAP = 8;
const DUR = 2550;
const CHIPS = [1.5, 2, 3, 5, 10, 100];

function tone(m: number): string {
  if (m >= 50) return 'ng-sl--x50';
  if (m >= 10) return 'ng-sl--x10';
  if (m >= 5) return 'ng-sl--x5';
  if (m >= 2) return 'ng-sl--x2';
  if (m >= 1.2) return 'ng-sl--x1';
  return 'ng-sl--x0';
}

function fmtSlideMult(m: number): string {
  if (!Number.isFinite(m)) return '1.00x';
  return m >= 100 ? `${m.toFixed(1)}x` : `${m.toFixed(2)}x`;
}

function idleReel(): number[] {
  let seed = 123456;
  const r = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 41 }, () => Math.max(1, Math.floor((0.94 / (1 - r() * 0.985)) * 100) / 100));
}

const ease = (t: number) => 1 - Math.pow(1 - t, 4.2);

export const SlidePage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [betStr, setBetStr] = useState('10,000');
  const [targetText, setTargetText] = useState('2.00');
  const [reel, setReel] = useState<number[]>(idleReel);
  const [res, setRes] = useState<{
    id: string;
    win: boolean;
    mult: number;
    target: number;
    pay: number;
    jitter: number;
  } | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [recent, setRecent] = useState<Array<{ id: string; mult: number; win: boolean }>>([]);
  const [wide, setWide] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 768 : true));

  const winRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    const onResize = () => setWide(window.innerWidth >= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const W = wide ? 96 : 72;
  const H = wide ? 96 : 76;

  const target = useMemo(() => {
    const v = parseFloat(String(targetText).replace(',', '.'));
    return Number.isFinite(v) ? v : NaN;
  }, [targetText]);
  const targetOk = Number.isFinite(target) && target >= 1.01 && target <= 1000;
  const chance = targetOk ? 94 / target : 0;
  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const estPayout = targetOk && betAmount > 0 ? Math.floor((betAmount * Math.round(target * 100)) / 100) : 0;

  const centerX = useCallback(
    (i: number) => {
      const ww = winRef.current?.clientWidth || 800;
      return ww / 2 - (i * (W + GAP) + W / 2);
    },
    [W]
  );

  const place = useCallback((x: number) => {
    if (stripRef.current) stripRef.current.style.transform = `translate3d(${x}px,0,0)`;
  }, []);

  useEffect(() => {
    if (busyRef.current) return;
    const idx = res ? 30 : 20;
    place(centerX(idx) + (res?.jitter || 0));
    const on = () => {
      if (!busyRef.current) place(centerX(res ? 30 : 20) + (res?.jitter || 0));
    };
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [W, centerX, place, res]);

  const animateTo = useCallback(
    (fromIdx: number, toIdx: number, jitter: number) =>
      new Promise<void>((resolve) => {
        const x0 = centerX(fromIdx);
        const x1 = centerX(toIdx) + jitter;
        const over = jitter > 0 ? -7 : 7;
        const t0 = performance.now();
        let lastTile: number | null = null;
        let lastX = x0;

        const step = (now: number) => {
          const t = Math.min(1, (now - t0) / DUR);
          const x = t >= 1 ? x1 + over : x0 + (x1 + over - x0) * ease(t);
          place(x);
          const ww = winRef.current?.clientWidth || 800;
          const tile = Math.floor((ww / 2 - x) / (W + GAP));
          if (lastTile !== null && tile !== lastTile) {
            dlSfx.slideTick(Math.min(2, Math.abs(x - lastX) / 18));
          }
          lastTile = tile;
          lastX = x;
          if (t < 1) {
            requestAnimationFrame(step);
            return;
          }
          const s0 = performance.now();
          const settle = (n2: number) => {
            const k = Math.min(1, (n2 - s0) / 220);
            place(x1 + over * (1 - (1 - Math.pow(1 - k, 3))));
            if (k < 1) requestAnimationFrame(settle);
            else resolve();
          };
          requestAnimationFrame(settle);
        };
        requestAnimationFrame(step);
      }),
    [centerX, place, W]
  );

  const play = useCallback(async () => {
    if (busyRef.current) return;
    if (!user) return setAuthModalOpen(true);
    if (!targetOk) {
      dlSfx.error();
      toast('Target must be between 1.01x and 1000x.', 'error');
      return;
    }
    if (betAmount < 10) {
      dlSfx.error();
      toast('Minimum bet is 10 Gems.', 'error');
      return;
    }
    busyRef.current = true;
    setSpinning(true);
    setRes(null);
    dlSfx.chip();
    try {
      const d = await apiFetch('/api/slide/play', {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount, target: Math.round(target * 100) / 100 }),
      });
      if (typeof d.balanceAfterBet === 'number') setBalanceLocal(d.balanceAfterBet);
      const values: number[] = Array.isArray(d.reel) ? d.reel.map(Number) : [];
      if (values.length < 31) throw new Error('Invalid reel returned.');
      setReel(values);
      const at = Number(d.result_index) || 30;
      const jitter = Math.round((Math.random() * 2 - 1) * W * 0.32);
      await new Promise((r) => requestAnimationFrame(r));
      place(centerX(3));
      await animateTo(3, at, jitter);
      dlSfx.slideStop();
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      const out = {
        id: d.game_id,
        win: Boolean(d.win),
        mult: Number(d.result_multiplier),
        target: Number(d.target),
        pay: Number(d.win_amount) || 0,
        jitter,
      };
      setRes(out);
      setRecent((r) => [{ id: out.id, mult: out.mult, win: out.win }, ...r].slice(0, 12));
      if (out.win) {
        const lvl = out.target >= 50 ? 3 : out.target >= 10 ? 2 : out.target >= 3 ? 1 : 0;
        setTimeout(() => dlSfx.win(lvl), 90);
      } else {
        setTimeout(() => dlSfx.lose(), 90);
      }
    } catch (err: any) {
      dlSfx.error();
      toast(err.message || 'Slide failed.', 'error');
      place(centerX(20));
    } finally {
      busyRef.current = false;
      setSpinning(false);
    }
  }, [user, setAuthModalOpen, targetOk, toast, betAmount, apiFetch, target, setBalanceLocal, W, place, centerX, animateTo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        void play();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [play]);

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/slide.svg" width={26} height={26} alt="" />
          <h1>SLIDE</h1>
          <span className="xg-rtp-pill">94% RTP · 41-CARD MULTIPLIER STRIP · UP TO 1,000x</span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      <div className="xg-layout ck-layout">
        {/* Clean HugoGambling Left Controls */}
        <div className="ck-controls">
          <div className="ck-ref-top">
            <div className="ck-ref-bet-block" style={{ marginTop: 0 }}>
              <div className="ck-ref-bet-head">
                <span className="ck-ref-bet-lbl">Bet Amount</span>
                {user && !spinning && (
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
                    disabled={spinning}
                    onChange={(e) => setBetStr(e.target.value)}
                    onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 10000))}
                  />
                </div>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={spinning}
                  onClick={() => setBetStr(formatGemsInputDisplay(betAmount + 100_000))}
                >
                  +100K
                </button>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={spinning}
                  onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, Math.floor(betAmount / 2))))}
                >
                  1/2
                </button>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={spinning}
                  onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, betAmount * 2)))}
                >
                  2x
                </button>
              </div>
            </div>

            <div className="ck-ref-bet-block">
              <div className="ck-ref-bet-head">
                <span className="ck-ref-bet-lbl">Target Multiplier</span>
                <span style={{ fontSize: 11.5, color: '#9e96d8', fontWeight: 700 }}>1.01x – 1000x</span>
              </div>
              <div className={`ck-ref-input-bar ${!targetOk ? 'err' : ''}`}>
                <div className="ck-ref-input-left">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={targetText}
                    disabled={spinning}
                    onChange={(e) => setTargetText(e.target.value.replace(/[^0-9.,]/g, ''))}
                    onBlur={() => {
                      if (targetOk) setTargetText(target.toFixed(2));
                    }}
                  />
                </div>
                <span className="sl-x-suffix">x</span>
              </div>
              <div className="sl-preset-grid">
                {CHIPS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={spinning}
                    className={`sl-preset-btn ${Math.abs(target - v) < 1e-6 ? 'active' : ''}`}
                    onClick={() => {
                      dlSfx.click();
                      setTargetText(v.toFixed(2));
                    }}
                  >
                    {v}x
                  </button>
                ))}
              </div>
            </div>

            <div className="ml-stat-pair">
              <div className="ml-stat-card">
                <span>WIN CHANCE</span>
                <strong>{targetOk ? `${chance >= 10 ? chance.toFixed(2) : chance.toFixed(3)}%` : '—'}</strong>
              </div>
              <div className="ml-stat-card">
                <span>PAYOUT ON WIN</span>
                <strong className="gold">{formatGems(estPayout)}</strong>
              </div>
            </div>
          </div>

          <div className="ck-ref-bottom">
            <button
              type="button"
              className="ck-ref-cta primary"
              disabled={spinning || !targetOk}
              onClick={() => void play()}
            >
              {spinning ? 'SLIDING...' : 'SLIDE'}
            </button>
          </div>
        </div>

        {/* Right 41-Card Horizontal Multiplier Strip Stage */}
        <div className="xg-stage sl2-stage">
          <div className="xg-stage-header" style={{ marginBottom: 0 }}>
            <span className="xg-chip">
              TARGET <strong className="gold">{targetOk ? fmtSlideMult(target) : '—'}</strong>
            </span>
            <div className="ml-recent-strip">
              {recent.slice(0, 8).map((r) => (
                <span key={r.id} className={`ml-rec-pill ${r.win ? 'win' : 'lose'}`}>
                  {fmtSlideMult(r.mult)}
                </span>
              ))}
            </div>
          </div>

          <div className="sl2-center">
            <div ref={winRef} className="ng-sl-window" style={{ height: wide ? 142 : 112 }}>
              <div
                ref={stripRef}
                className="ng-sl-strip"
                style={{ gap: GAP, top: '50%', marginTop: -H / 2 }}
              >
                {reel.map((m, i) => {
                  const landed = Boolean(res && i === 30);
                  const hit = targetOk && m >= target;
                  return (
                    <div
                      key={`${i}-${m}`}
                      className={`ng-sl ${tone(m)} ${
                        landed ? (res?.win ? 'ng-sl--win' : 'ng-sl--lose') : ''
                      } ${hit && !spinning ? 'ng-sl--hit' : ''}`}
                      style={{ width: W, height: H }}
                    >
                      <span className="ng-sl__v">{fmtSlideMult(m)}</span>
                    </div>
                  );
                })}
              </div>

              {/* Center Indicator Needle */}
              <div className={`ng-sl-pointer ${res ? (res.win ? 'win' : 'lose') : ''}`}>
                <i className="ng-sl-pointer-top" />
                <span className="ng-sl-pointer-line" />
                <i className="ng-sl-pointer-bot" />
              </div>
            </div>

            <div className="sl2-outcome">
              {res ? (
                <>
                  <div className={`sl2-big-mult ${res.win ? 'win' : 'lose'}`}>{fmtSlideMult(res.mult)}</div>
                  <div className="sl2-sub">
                    {res.win ? (
                      <>
                        WON <img src="/assets/icons/coin.png" width={15} height={15} alt="" />{' '}
                        <strong className="green">+{formatGems(res.pay)} GEMS</strong>
                      </>
                    ) : (
                      <>Target {fmtSlideMult(res.target)} missed</>
                    )}
                  </div>
                </>
              ) : (
                <span className="ml-hotkey-hint">PRESS SPACE OR CLICK SLIDE TO SPIN THE TAPE</span>
              )}
            </div>
          </div>

          <div className="sl2-legend">
            <span className="sl2-leg-dot x0">&lt;1.2x</span>
            <span className="sl2-leg-dot x1">1.2x+</span>
            <span className="sl2-leg-dot x2">2x+</span>
            <span className="sl2-leg-dot x5">5x+</span>
            <span className="sl2-leg-dot x10">10x+</span>
            <span className="sl2-leg-dot x50">50x+</span>
          </div>
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
