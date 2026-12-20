import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { playSound, watchSpinnerTicks } from '../utils/sound';
import { Avatar } from '../components/Avatar';
import './RoulettePage.css';

// Exact HugoGambling 15-tile wheel order (from roulette-d1225a0a.js)
const WHEEL = [1, 14, 2, 13, 3, 12, 4, 0, 11, 5, 10, 6, 9, 7, 8];
const TRACK = [...WHEEL, ...WHEEL, ...WHEEL, ...WHEEL, ...WHEEL, ...WHEEL, ...WHEEL];

function tileColor(n: number): 'gold' | 'green' | 'red' {
  if (n === 0) return 'gold';
  if (n >= 1 && n <= 7) return 'green';
  return 'red';
}

export const RoulettePage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();
  const [state, setState] = useState<any>(null);
  const [betAmount, setBetAmount] = useState('10000');
  const [now, setNow] = useState(Date.now());
  const [phaseWinners, setPhaseWinners] = useState(false);

  const iconTrackRef = useRef<HTMLDivElement | null>(null);
  const numTrackRef = useRef<HTMLDivElement | null>(null);
  const lastResultRef = useRef<number>(0);
  const lastRoundRef = useRef<number>(0);
  const stopTicksRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    apiFetch('/api/roulette/state').then(setState).catch(() => {});
    const unsub = subscribeWs('roulette:state', (p) => setState(p.data));
    const timer = setInterval(() => setNow(Date.now()), 80);
    return () => {
      unsub();
      clearInterval(timer);
      stopTicksRef.current?.();
    };
  }, [apiFetch, subscribeWs]);

  // Exact Dual-Track Web Animations API Spin + Real-Time DOMMatrix Tick Sound
  useEffect(() => {
    if (!state || state.status !== 'rolling' || typeof state.result !== 'number') {
      if (state?.status === 'betting') setPhaseWinners(false);
      return;
    }
    if (lastRoundRef.current === state.roundId) return;
    lastRoundRef.current = state.roundId;

    const posOf = (num: number) => WHEEL.indexOf(num) * 85 + 40;
    const startX = posOf(lastResultRef.current) + 1275;
    const finalBase = posOf(state.result) + 1275;
    const spinTarget = finalBase + 5100;
    const jitter = Math.floor(Math.random() * 71) - 35;
    lastResultRef.current = state.result;

    const keyframes = [
      { transform: `translateX(-${startX}px)`, offset: 0, easing: 'cubic-bezier(.14,.15,0,1)' },
      { transform: `translateX(-${spinTarget + jitter}px)`, offset: 0.9, easing: 'cubic-bezier(.14,.15,0,1)' },
      { transform: `translateX(-${spinTarget + jitter}px)`, offset: 0.95, easing: 'cubic-bezier(.14,.15,0,1)' },
      { transform: `translateX(-${spinTarget}px)`, offset: 1, easing: 'cubic-bezier(.14,.15,0,1)' },
      { transform: `translateX(-${finalBase}px)`, offset: 1, easing: 'cubic-bezier(.14,.15,0,1)' },
    ];
    const rollTime = state.rollTime || 5000;
    setPhaseWinners(false);

    [iconTrackRef.current, numTrackRef.current].forEach((el) => {
      if (!el) return;
      el.getAnimations().forEach((a) => a.cancel());
      el.animate(keyframes, { iterations: 1, duration: rollTime, fill: 'forwards' });
    });

    // Sync crisp spin_tick audio to actual tiles passing the center selector!
    stopTicksRef.current?.();
    if (iconTrackRef.current) {
      stopTicksRef.current = watchSpinnerTicks(iconTrackRef.current, rollTime, 'x', 85, 42.5);
    }

    const t1 = setTimeout(() => {
      setPhaseWinners(true);
      playSound('win', 0.55);
    }, rollTime);
    const t2 = setTimeout(() => setPhaseWinners(false), rollTime + 2100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [state?.status, state?.roundId, state?.result, state?.rollTime]);

  async function placeBet(color: 'green' | 'gold' | 'red') {
    if (!user) return setAuthModalOpen(true);
    const amt = Math.floor(Number(betAmount || 0));
    if (amt < 1) return;
    try {
      const d = await apiFetch('/api/roulette/bet', {
        method: 'POST',
        body: JSON.stringify({ color, amount: amt }),
      });
      setBalanceLocal(d.balance);
      playSound('click', 0.5);
      toast(`Successfully placed a bet on ${color} for ${formatGems(amt)} gems.`, 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  function addBet(delta: number) {
    const cur = Number(betAmount) || 0;
    setBetAmount(String(Math.max(0, Math.floor(cur + delta))));
  }

  const history: number[] = state?.history || [];
  const last100 = {
    green: history.filter((n) => tileColor(n) === 'green').length,
    gold: history.filter((n) => tileColor(n) === 'gold').length,
    red: history.filter((n) => tileColor(n) === 'red').length,
  };

  const betLeftMs = Math.max(0, (state?.betEndsAt || now) - now);
  const betPct = state?.betTime ? Math.min(100, (betLeftMs / state.betTime) * 100) : 0;
  const isRolling = state?.status === 'rolling';

  return (
    <div className="rl-container fadein">
      {/* 1:1 Roulette Header */}
      <div className="rl-header">
        <p className="rl-desc rl-prev-label">PREVIOUS 10 ROLLS</p>
        <div className="rl-lastten">
          {history.slice(0, 10).map((n, i) => (
            <div
              key={i}
              className={`rl-icon-tile small ${tileColor(n)}`}
              title={`#${n} (${tileColor(n)})`}
            />
          ))}
        </div>

        <div className="rl-timer-container">
          {isRolling ? (
            <p className="rl-rolling">
              ROLLING <span className="white">NOW</span>
            </p>
          ) : (
            <p className="rl-rolling">
              ROLLING IN <span className="white">{Math.ceil(betLeftMs / 1000)}s</span>
            </p>
          )}
          <div className="rl-timer">
            <div className="rl-bar" style={{ width: isRolling ? '0%' : `${betPct}%` }} />
          </div>
        </div>

        <p className="rl-title">LAST 100</p>
        <div className="rl-stats">
          <div className="rl-stat">
            <p className="rl-desc green">{last100.green}</p>
            <div className="rl-icon-tile small green" />
          </div>
          <div className="rl-stat">
            <p className="rl-desc gold">{last100.gold}</p>
            <div className="rl-icon-tile small gold" />
          </div>
          <div className="rl-stat">
            <p className="rl-desc red">{last100.red}</p>
            <div className="rl-icon-tile small red" />
          </div>
        </div>
      </div>

      {/* Exact Dual-Track Spinner */}
      <div className="rl-spinner-wrap">
        <img className="rl-selector" src="/assets/icons/selector.png" width={20} alt="" />

        <div className="rl-icons-box">
          <div ref={iconTrackRef} className="rl-track">
            {TRACK.map((num, idx) => {
              const c = tileColor(num);
              const isWinner = phaseWinners && num === state?.result;
              const isDimmed = phaseWinners && num !== state?.result;
              return (
                <div
                  key={idx}
                  className={`rl-icon-tile large ${c} ${isDimmed ? 'dimmed' : ''} ${isWinner ? 'winner-glow' : ''}`}
                />
              );
            })}
          </div>
        </div>

        <div className="rl-numbers-box">
          <div ref={numTrackRef} className="rl-track">
            {TRACK.map((num, idx) => {
              const c = tileColor(num);
              const isDimmed = phaseWinners && num !== state?.result;
              return (
                <div key={idx} className={`rl-num-tile ${c} ${isDimmed ? 'dimmed' : ''}`}>
                  <p>{num}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Exact Bet Controls Bar with Coin Icons */}
      <div className="rl-bet-bar">
        <p className="rl-desktop-only">BET AMOUNT</p>
        <div className="rl-amount-wrap">
          <img src="/assets/icons/coin.png" height={16} alt="" />
          <input
            type="number"
            placeholder="0"
            value={betAmount}
            onChange={(e) => setBetAmount(e.target.value)}
          />
        </div>

        <button type="button" className="rl-ctrl rl-desktop-only" onClick={() => setBetAmount('0')}>
          <p style={{ color: '#9F9AC8' }}>CLEAR</p>
        </button>

        {[
          { label: '+1K', val: 1_000 },
          { label: '+10K', val: 10_000 },
          { label: '+100K', val: 100_000 },
          { label: '+1M', val: 1_000_000 },
          { label: '+10M', val: 10_000_000 },
        ].map((chip) => (
          <button key={chip.label} type="button" className="rl-ctrl rl-desktop-only" onClick={() => addBet(chip.val)}>
            <img src="/assets/icons/coin.png" height={15} alt="" />
            <p>{chip.label}</p>
          </button>
        ))}

        <button
          type="button"
          className="rl-ctrl"
          onClick={() => setBetAmount(String(Math.max(0, Math.floor((Number(betAmount) || 0) / 2))))}
        >
          <p className="gray">1/2</p>
        </button>
        <button
          type="button"
          className="rl-ctrl"
          onClick={() => setBetAmount(String(Math.floor((Number(betAmount) || 0) * 2)))}
        >
          <p className="gray">2X</p>
        </button>
        <button
          type="button"
          className="rl-ctrl"
          onClick={() => user && setBetAmount(String(Math.floor(user.balance)))}
        >
          <p className="gold">MAX</p>
        </button>
      </div>

      {/* Exact 3 Translucent Glowing Bet Columns */}
      <div className="rl-colors">
        {(
          [
            { key: 'green', mult: 2, icon: '/assets/icons/greentotem.png' },
            { key: 'gold', mult: 14, icon: '/assets/icons/goldh.svg' },
            { key: 'red', mult: 2, icon: '/assets/icons/redtotem.png' },
          ] as const
        ).map((col) => {
          const bets = (state?.bets || [])
            .filter((b: any) => b.color === col.key)
            .sort((a: any, b: any) => Number(b.amount) - Number(a.amount));
          const isWinCol = phaseWinners && state?.color === col.key;
          const isLoseCol = phaseWinners && state?.color !== col.key;
          const sign = !phaseWinners ? '' : isWinCol ? '+' : '-';
          const rawTotal = bets.reduce((s: number, b: any) => s + Number(b.amount || 0), 0);
          const displayAmt = (amt: number) => (isWinCol ? amt * col.mult : amt);

          return (
            <div key={col.key} className={`rl-col ${isLoseCol ? 'gray' : ''}`}>
              <button type="button" className={`rl-color-btn ${col.key}`} onClick={() => placeBet(col.key)}>
                <img src={col.icon} height={50} alt="" />
                <p>PLACE BET</p>
                <p className={`rl-win-label ${col.key}`}>WIN {col.mult}X</p>
              </button>

              <div className="rl-bets-header">
                <p>{bets.length} PLAYERS</p>
                <p className="rl-total gold">
                  <img src="/assets/icons/coin.png" height={15} alt="" />
                  <span>
                    {sign}
                    {formatGems(displayAmt(rawTotal))}
                  </span>
                </p>
              </div>

              <div>
                {bets.map((b: any, idx: number) => (
                  <div
                    key={`${b.userId}-${idx}`}
                    className={`rl-bet-row ${idx === 0 ? `${col.key}-top` : ''}`}
                  >
                    <div className="rl-user">
                      <Avatar username={b.username} xp={b.xp} size={30} />
                      <p style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {b.username}
                      </p>
                      {idx === 0 && <p className="rl-top-badge">TOP BET</p>}
                    </div>
                    <p className="rl-total">
                      <img src="/assets/icons/coin.png" height={15} alt="" />
                      <span>
                        {sign}
                        {formatGems(displayAmt(Number(b.amount || 0)))}
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
