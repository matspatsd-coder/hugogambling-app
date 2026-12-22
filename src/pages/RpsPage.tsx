import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound, synthRpsBeat, synthRpsOutcome } from '../utils/sound';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';

type RpsChoice = 'rock' | 'paper' | 'scissors';

// Exact 4 Inline SVG Hands verbatim from RpsHand.vue (0274)
const RpsHandSvg: React.FC<{ hand: RpsChoice | null; size?: number }> = ({ hand, size = 64 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {hand === 'rock' ? (
      <g>
        <path d="M4.5 15 L6.5 8 L11.5 4.5 L17.5 6 L20.5 11.5 L19 17.5 L12.5 20 L6.5 19 Z" />
        <path d="M11.5 4.5 L10.5 10 L14 12.5" />
        <path d="M6.5 8 L10.5 10" />
      </g>
    ) : hand === 'paper' ? (
      <g>
        <path d="M14 3v4a1 1 0 0 0 1 1h4" />
        <path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z" />
        <path d="M9 9h1" />
        <path d="M9 13h6" />
        <path d="M9 17h6" />
      </g>
    ) : hand === 'scissors' ? (
      <g>
        <circle cx="6" cy="7" r="3" />
        <circle cx="6" cy="17" r="3" />
        <path d="M8.6 8.6l10.4 10.4" />
        <path d="M8.6 15.4l10.4 -10.4" />
      </g>
    ) : (
      <g>
        <path d="M8 8a3.5 3 0 0 1 3.5 -3h1a3.5 3 0 0 1 3.5 3a3 3 0 0 1 -2 3a3 4 0 0 0 -2 4" />
        <path d="M12 19l0 .01" />
      </g>
    )}
  </svg>
);

const BEAT_HANDS: RpsChoice[] = ['rock', 'paper', 'scissors'];

function rpsMult(wins: number): number {
  if (wins < 1) return 1;
  return Math.floor(9500 * Math.pow(2, wins)) / 10000;
}

export const RpsPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [betStr, setBetStr] = useState('1,000');
  const [game, setGame] = useState<any>(null);
  const [throwing, setThrowing] = useState(false);
  const [beat, setBeat] = useState(0);
  const [displayPlayer, setDisplayPlayer] = useState<RpsChoice | null>(null);
  const [displayHouse, setDisplayHouse] = useState<RpsChoice | null>(null);
  const [lastOutcome, setLastOutcome] = useState<'win' | 'tie' | 'lose' | null>(null);
  const [winPopup, setWinPopup] = useState<{ mult: number; payout: number } | null>(null);
  const histRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!user) return;
    apiFetch('/api/rps/active')
      .then((d) => {
        if (d.game && d.game.state === 'created') setGame(d.game);
      })
      .catch(() => {});
  }, [user, apiFetch]);

  useEffect(() => {
    if (histRef.current) {
      histRef.current.scrollTo({ left: histRef.current.scrollWidth, behavior: 'smooth' });
    }
  }, [game?.history?.length]);

  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const isActive = Boolean(game && game.state === 'created');
  const wins = game?.wins || 0;

  async function startGame() {
    if (!user) return setAuthModalOpen(true);
    if (betAmount < 1) return toast('Enter a valid bet amount.', 'error');
    setWinPopup(null);
    setLastOutcome(null);
    setDisplayPlayer(null);
    setDisplayHouse(null);
    try {
      const d = await apiFetch('/api/rps/start', {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount }),
      });
      setGame(d.game);
      setBalanceLocal(d.balance);
      playSound('click', 0.45);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function throwHand(pick: RpsChoice) {
    if (!isActive || throwing) return;
    setThrowing(true);
    setLastOutcome(null);
    setBeat(0);

    // Fire server pick immediately while running the exact 900ms 3-beat choreography!
    const reqPromise = apiFetch('/api/rps/pick', {
      method: 'POST',
      body: JSON.stringify({ pick }),
    });

    synthRpsBeat(0, 0.9);
    const t1 = window.setTimeout(() => {
      setBeat(1);
      synthRpsBeat(1, 0.9);
    }, 300);
    const t2 = window.setTimeout(() => {
      setBeat(2);
      synthRpsBeat(2, 0.9);
    }, 600);

    try {
      const [d] = await Promise.all([reqPromise, new Promise((r) => setTimeout(r, 900))]);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setThrowing(false);
      setDisplayPlayer(d.throwResult.pick);
      setDisplayHouse(d.throwResult.house);
      setLastOutcome(d.throwResult.result);
      setGame(d.game);
      setBalanceLocal(d.balance);
      synthRpsOutcome(d.throwResult.result, 0.9);
    } catch (err: any) {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setThrowing(false);
      toast(err.message, 'error');
    }
  }

  async function cashoutStreak() {
    if (!isActive || wins < 1 || throwing) return;
    try {
      const d = await apiFetch('/api/rps/cashout', { method: 'POST' });
      setGame(d.game);
      setBalanceLocal(d.balance);
      playSound('dp_cash', 0.8);
      setWinPopup({ mult: d.multiplier, payout: d.payout });
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  // Sliding 8-step streak ladder (exact RpsGame.vue: start = Math.max(1, wins - 2))
  const ladderStart = Math.max(1, wins - 2);
  const ladderSteps = Array.from({ length: 8 }, (_, i) => ladderStart + i);
  const shownPlayerHand = throwing ? BEAT_HANDS[beat % 3] : displayPlayer;
  const shownHouseHand = throwing ? BEAT_HANDS[beat % 3] : displayHouse;

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/rps.svg" width={24} height={24} alt="" />
          <h1>ROCK PAPER SCISSORS</h1>
          <span className="xg-rtp-pill">95% RTP · 0.95 × 2ⁿ STREAK LADDER</span>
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
              <span>CHOOSE YOUR HAND</span>
              <span className="gold">NEXT: {rpsMult(wins + 1).toFixed(2)}x</span>
            </div>
            <div className="rps-hand-btns">
              {(['rock', 'paper', 'scissors'] as RpsChoice[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  className="rps-pick-btn"
                  disabled={!isActive || throwing}
                  onClick={() => void throwHand(c)}
                >
                  <RpsHandSvg hand={c} size={28} />
                  <span>{c.toUpperCase()}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="xg-stat-box">
            <span>WIN STREAK</span>
            <strong className="green">{wins} WINS ({rpsMult(wins).toFixed(2)}x)</strong>
          </div>

          <div className="xg-stat-box">
            <span>CURRENT PAYOUT</span>
            <strong className="gold">
              <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
              {formatGems(isActive ? game.payout : Math.floor(betAmount * 1.9))}
            </strong>
          </div>

          {isActive ? (
            <button
              type="button"
              className="xg-cashout-btn"
              disabled={wins < 1 || throwing}
              onClick={() => void cashoutStreak()}
            >
              CASH OUT {wins > 0 ? `${formatGems(game.payout)} GEMS` : '(WIN 1 ROUND)'}
            </button>
          ) : (
            <button type="button" className="bevel-gold xg-primary-btn" onClick={() => void startGame()}>
              PLACE BET &amp; START STREAK
            </button>
          )}
        </div>

        {/* Right VS Arena Stage */}
        <div className="xg-stage rps-stage">
          {/* Sliding 8-Step Streak Multiplier Ladder */}
          <div className="rps-ladder">
            {ladderSteps.map((stepNum) => {
              const done = stepNum <= wins;
              const next = stepNum === wins + 1;
              const m = rpsMult(stepNum);
              return (
                <div key={stepNum} className={`rps-ladder-pill ${done ? 'done' : next ? 'next' : ''}`}>
                  <span className="rps-step-idx">#{stepNum}</span>
                  <strong>{m >= 100 ? `${m.toFixed(0)}x` : `${m.toFixed(2)}x`}</strong>
                </div>
              );
            })}
          </div>

          {/* Twin VS Arena Hand Rings */}
          <div className="rps-arena">
            <div className={`rps-side ${lastOutcome === 'win' ? 'won' : lastOutcome === 'lose' ? 'lost' : lastOutcome === 'tie' ? 'tie' : ''}`}>
              <span className="rps-side-lbl">YOU</span>
              <div className={`rps-ring ${throwing ? 'shaking' : ''}`}>
                <RpsHandSvg hand={shownPlayerHand} size={74} />
              </div>
              <span className="rps-hand-name">{shownPlayerHand ? shownPlayerHand.toUpperCase() : 'READY'}</span>
            </div>

            <div className="rps-vs-badge">VS</div>

            <div className={`rps-side ${lastOutcome === 'lose' ? 'won' : lastOutcome === 'win' ? 'lost' : lastOutcome === 'tie' ? 'tie' : ''}`}>
              <span className="rps-side-lbl">HOUSE</span>
              <div className={`rps-ring ${throwing ? 'shaking' : ''}`}>
                <RpsHandSvg hand={shownHouseHand} size={74} />
              </div>
              <span className="rps-hand-name">{shownHouseHand ? shownHouseHand.toUpperCase() : 'WAITING'}</span>
            </div>
          </div>

          {/* Live Status / Beat Text */}
          <div className={`rps-status-text ${lastOutcome || ''}`}>
            {throwing
              ? beat === 0
                ? 'ROCK...'
                : beat === 1
                  ? 'PAPER...'
                  : 'SCISSORS!'
              : lastOutcome === 'win'
                ? `YOU WIN! Streak ${wins} (${rpsMult(wins).toFixed(2)}x) — Cash out or double up!`
                : lastOutcome === 'tie'
                  ? 'TIE! No loss — throw again!'
                  : lastOutcome === 'lose'
                    ? 'HOUSE WINS! Place a new bet to start a fresh streak.'
                    : isActive
                      ? 'Pick Rock, Paper, or Scissors on the left!'
                      : 'Place a bet to challenge the House!'}
          </div>

          {/* Scrollable Throw History */}
          {game?.history?.length > 0 && (
            <div className="rps-history" ref={histRef}>
              {game.history.map((h: any, idx: number) => (
                <div key={idx} className={`rps-hist-item ${h.result}`}>
                  <span>{h.pick.toUpperCase()}</span>
                  <span style={{ opacity: 0.6 }}>vs</span>
                  <span>{h.house.toUpperCase()}</span>
                </div>
              ))}
            </div>
          )}

          {winPopup && (
            <div className="xg-win-popup">
              <div className="xg-win-kicker">STREAK CASHED OUT!</div>
              <div className="xg-win-mult">{winPopup.mult.toFixed(2)}x</div>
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
