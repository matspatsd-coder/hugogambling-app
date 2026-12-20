import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents, mcAvatarUrl, rarityTier } from '../utils/format';
import { playSound, watchSpinnerTicks } from '../utils/sound';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import './CoinflipPage.css';
import './JackpotPage.css';

export const JackpotPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();
  const [state, setState] = useState<any>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [depositAmt, setDepositAmt] = useState<number>(50_000);
  const [now, setNow] = useState(Date.now());
  const [spotlightWinner, setSpotlightWinner] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const lastSpunRound = useRef<number>(0);

  useEffect(() => {
    apiFetch('/api/jackpot/state').then(setState).catch(() => {});
    const unsub = subscribeWs('jackpot:state', (p) => setState(p.data));
    const t = setInterval(() => setNow(Date.now()), 120);
    return () => {
      unsub();
      clearInterval(t);
    };
  }, [apiFetch, subscribeWs]);

  // Exact Horizontal 80px-tile Spinner Animation (GPU translateX + DOMMatrixReadOnly tick audio sync!)
  useEffect(() => {
    if (!state || state.status !== 'rolling' || !state.reel?.length) return;
    if (lastSpunRound.current === state.roundId) return;
    lastSpunRound.current = state.roundId;

    const el = trackRef.current;
    if (!el) return;
    const tileW = 80;
    const gap = 8;
    const step = tileW + gap;
    const half = tileW / 2;
    const startOffset = 9 * step + half;
    const winOffset = 50 * step + half;
    const jitter = Math.floor(Math.random() * 72) - 36;
    const dur = state.rollTime || 5000;

    setSpotlightWinner(false);
    el.getAnimations().forEach((a) => a.cancel());
    el.animate(
      [
        { transform: `translateX(${-startOffset}px)`, offset: 0, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateX(${-(winOffset + jitter)}px)`, offset: 0.9, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateX(${-(winOffset + jitter)}px)`, offset: 0.95, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateX(${-winOffset}px)`, offset: 1, easing: 'cubic-bezier(.05,.85,.3,1)' },
      ],
      { duration: dur, fill: 'forwards' }
    );

    const stopTicks = watchSpinnerTicks(el, dur, 'x', step, half);
    const t1 = setTimeout(() => {
      setSpotlightWinner(true);
      playSound('win', 0.8);
    }, dur);

    return () => {
      stopTicks();
      clearTimeout(t1);
    };
  }, [state?.status, state?.roundId, state?.reel, state?.rollTime]);

  async function joinPot() {
    if (!user) return setAuthModalOpen(true);
    const cleanAmt = Math.max(100, Math.floor(Number(depositAmt) || 100));
    try {
      const d = await apiFetch('/api/jackpot/join', {
        method: 'POST',
        body: JSON.stringify({ amount: cleanAmt }),
      });
      setBalanceLocal(d.balance);
      setJoinOpen(false);
      playSound('deposit', 0.65);
      toast(`Deposited ${formatGems(cleanAmt)} Gems into the Jackpot!`, 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function callBot() {
    if (!user) return setAuthModalOpen(true);
    try {
      await apiFetch('/api/jackpot/bot', { method: 'POST' });
      playSound('click', 0.5);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  const entries: any[] = state?.entries || [];
  const myEntry = user ? entries.find((e) => e.userId === user.id) : null;
  const myChance = myEntry && state?.total > 0 ? (myEntry.amount / state.total) * 100 : 0;
  const leftMs = state?.status === 'counting' ? Math.max(0, (state.countEndsAt || now) - now) : 0;
  const leftPct = state?.betTime ? Math.min(100, (leftMs / state.betTime) * 100) : 0;
  const isFinished = state?.status === 'ended' || state?.status === 'winner';

  const maxSlider = Math.max(100, Math.floor(user?.balance || 1_000_000));
  const sliderPct = Math.min(100, Math.max(0, ((depositAmt - 100) / Math.max(1, maxSlider - 100)) * 100));

  return (
    <div className="jp-page">
      {/* 1:1 Jackpot Header */}
      <div className="jp-header">
        <div className="jp-header-section">
          <p className="jp-title">
            <img src="/assets/icons/coin2.svg" height={18} alt="" />
            JACKPOT - #{state?.roundId || '—'}
          </p>
        </div>

        <div className="jp-header-section right">
          <button type="button" className="bevel-purple jp-bot-btn" onClick={callBot}>
            ADD BOT TO POT
          </button>
          <button
            type="button"
            className="bevel-gold jp-join-btn"
            onClick={() => {
              playSound('click', 0.4);
              user ? setJoinOpen(true) : setAuthModalOpen(true);
            }}
          >
            JOIN POT
          </button>
        </div>
      </div>

      <div className="jp-divider" />

      {/* 1:1 4 Stat Cards */}
      <div className="jp-stats">
        <div className="jp-stat">
          <p className="jp-stat-value">{myChance.toFixed(2)}%</p>
          <p className="jp-stat-label">YOUR CHANCE</p>
        </div>

        <div className="jp-stat">
          <p className="jp-stat-value">{entries.length}</p>
          <p className="jp-stat-label">TOTAL PLAYERS</p>
        </div>

        <div className="jp-stat">
          <p className="jp-stat-value">
            <img src="/assets/icons/coin.png" height={18} alt="" />
            <span>
              {formatGems(state?.total || 0)}
              <span className="gray">{formatCents(state?.total || 0)}</span>
            </span>
          </p>
          <p className="jp-stat-label">TOTAL AMOUNT</p>
        </div>

        <div className="jp-stat gold-card">
          <p className="jp-stat-value">
            <img src="/assets/icons/coin.png" height={18} alt="" />
            <span>
              {formatGems(myEntry?.amount || 0)}
              <span className="gray">{formatCents(myEntry?.amount || 0)}</span>
            </span>
          </p>
          <p className="jp-stat-label">DEPOSITED VALUE</p>
        </div>
      </div>

      {/* 1:1 35px Dashed Countdown Bar */}
      <div className="jp-timer-container">
        <div className="jp-timer-bg">
          <div
            className="jp-timer-fill"
            style={{
              width:
                state?.status === 'counting'
                  ? `${leftPct}%`
                  : state?.status === 'rolling'
                  ? '100%'
                  : '0%',
            }}
          />
        </div>

        <p className="jp-timer-text">
          {state?.status === 'counting' && <img src="/assets/icons/timer.svg" height={17} width={15} alt="" />}
          <span>
            {state?.status === 'waiting'
              ? 'WAITING FOR PLAYERS... (ADD 2+ PLAYERS OR CLICK ADD BOT)'
              : state?.status === 'counting'
              ? `${(leftMs / 1000).toFixed(1)}s`
              : state?.status === 'rolling'
              ? 'ROLLING JACKPOT...'
              : 'ROUND COMPLETE!'}
          </span>
        </p>
      </div>

      {/* 1:1 100px Vignette Users / Spinner Arena */}
      <div
        className={`jp-users-arena ${
          state?.status === 'waiting' || state?.status === 'counting' ? 'scrollable' : ''
        }`}
      >
        {state?.status === 'rolling' && (
          <img className="jp-selector-arrow" src="/assets/icons/selector.png" height={18} alt="" />
        )}

        {isFinished && state?.winner ? (
          <div className="jp-winner-view">
            <div className="jp-user-tile won">
              <p className="jp-tile-percent">
                {((state.winner.chance ?? state.winner.percent ?? 0) * 100).toFixed(1)}%
              </p>
              <img
                className="jp-tile-avatar"
                src={mcAvatarUrl(state.winner.username, 64)}
                onError={(e) => ((e.target as HTMLImageElement).src = '/assets/icons/anon.png')}
                height={46}
                width={46}
                alt=""
              />
              <div className="jp-tile-bar" />
            </div>

            <div>
              <p className="jp-winner-details">
                <span className="white bold">{state.winner.username}</span>
                <span>WON</span>
                <img src="/assets/icons/coin.png" height={17} width={17} alt="" />
                <span className="bold white">
                  {formatGems(state.winner.payout)}
                  <span className="gray">{formatCents(state.winner.payout)}</span>
                </span>
                <span>WITH A</span>
                <span className="white bold">
                  {((state.winner.chance ?? state.winner.percent ?? 0) * 100).toFixed(2)}%
                </span>
                <span>CHANCE</span>
              </p>
              <p className="jp-winner-ticket">
                Winning ticket: #{formatGems(state.winner.ticket || 0)} / {formatGems(state.winner.totalTickets || 0)}
              </p>
            </div>
          </div>
        ) : state?.status === 'rolling' && state?.reel?.length > 0 ? (
          <div ref={trackRef} className="jp-spinner-track">
            {state.reel.map((tile: any, idx: number) => {
              const isWin = spotlightWinner && idx === 50;
              const isLum = spotlightWinner && idx !== 50;
              return (
                <div key={idx} className={`jp-user-tile ${isWin ? 'won' : isLum ? 'lum' : ''}`}>
                  <p className="jp-tile-percent">{(tile.percent * 100).toFixed(1)}%</p>
                  <img
                    className="jp-tile-avatar"
                    src={mcAvatarUrl(tile.username, 64)}
                    onError={(e) => ((e.target as HTMLImageElement).src = '/assets/icons/anon.png')}
                    height={46}
                    width={46}
                    alt=""
                  />
                  <div className="jp-tile-bar" style={{ background: tile.color }} />
                </div>
              );
            })}
          </div>
        ) : entries.length === 0 ? (
          <p style={{ color: '#837ec1', fontWeight: 700, fontSize: 14 }}>
            Be the first to deposit Gems into this Jackpot pot!
          </p>
        ) : (
          entries.map((e) => (
            <div key={e.userId} className="jp-user-tile">
              <p className="jp-tile-percent">{(e.percent * 100).toFixed(1)}%</p>
              <img
                className="jp-tile-avatar"
                src={mcAvatarUrl(e.username, 64)}
                onError={(e) => ((e.target as HTMLImageElement).src = '/assets/icons/anon.png')}
                height={46}
                width={46}
                alt=""
              />
              <div className="jp-tile-bar" style={{ background: e.color }} />
            </div>
          ))
        )}
      </div>

      {/* 1:1 85px Dashed Rarity Bet Rows */}
      <div className="jp-bets-list">
        {entries.map((e) => {
          const tier = rarityTier(e.amount);
          return (
            <div key={e.userId} className={`jp-bet-row ${tier}`}>
              <div className="jp-bet-item">
                <span className="jp-bet-color-bar" style={{ background: e.color }} />
                <div className={`cf-item-badge ${tier}`}>
                  <img src="/assets/icons/fancycoin.png" height={35} width={35} alt="Gems" />
                </div>
                <div className="jp-bet-item-name">
                  <p className="gold bold">GEMS COIN STACK</p>
                  <p style={{ fontSize: 11, color: '#ada3ef', marginTop: 2 }}>
                    {(e.percent * 100).toFixed(2)}% CHANCE
                  </p>
                </div>
              </div>

              <div className="cost jp-bet-cost">
                <img src="/assets/icons/coin.png" height={16} width={16} alt="" />
                <span>
                  {formatGems(e.amount)}
                  <span className="gray">{formatCents(e.amount)}</span>
                </span>
              </div>

              <div className="jp-bet-user">
                <LevelBadge xp={e.xp} />
                <p className="jp-bet-username">{e.username}</p>
                <Avatar username={e.username} xp={e.xp} size={40} />
              </div>
            </div>
          );
        })}
      </div>

      {/* 1:1 Jackpot Join Modal (Portaled to document.body) */}
      {joinOpen &&
        createPortal(
          <div className="cf-modal-backdrop" onClick={() => setJoinOpen(false)}>
          <div className="cf-create-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cf-create-header">
              <button
                type="button"
                className="cf-exit-btn bevel-light"
                onClick={() => setJoinOpen(false)}
                aria-label="Close"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="10" height="8" viewBox="0 0 10 8" fill="none">
                  <path
                    d="M3.9497 0.447999L5.21006 1.936L6.45216 0.447999C6.68353 0.149333 6.95752 0 7.27413 0H9.6122C9.79486 0 9.90445 0.0533333 9.94099 0.16C9.9897 0.256 9.95925 0.362666 9.84966 0.48L6.79921 3.968L9.88619 7.52C9.99578 7.63733 10.0262 7.74933 9.97752 7.856C9.94099 7.952 9.83139 8 9.64873 8H6.96361C6.68353 8 6.40954 7.85067 6.14163 7.552L4.863 6.048L3.58438 7.552C3.31647 7.85067 3.04857 8 2.78067 8H0.351272C0.180788 8 0.071191 7.952 0.0224814 7.856C-0.0262283 7.74933 0.00421525 7.63733 0.113812 7.52L3.27385 3.936L0.296473 0.48C0.186876 0.362666 0.150344 0.256 0.186876 0.16C0.235586 0.0533333 0.345183 0 0.515667 0H2.8172C3.13381 0 3.51131 0.149333 3.9497 0.447999Z"
                    fill="#ADA3EF"
                  />
                </svg>
              </button>

              <p className="cf-create-title">
                <img src="/assets/icons/coin2.svg" height={18} alt="" />
                JOIN JACKPOT POT
              </p>

              <div className="cf-min-pill">
                <span>MINIMUM</span>
                <img src="/assets/icons/coin.png" height={13} alt="" />
                <span className="white">100</span>
              </div>
            </div>

            <div className="cf-create-body">
              <div className="cf-stake-vault gold">
                <div className="cf-coin-stage">
                  <div className="cf-vault-aura gold" />
                  <img className="cf-spiral" src="/assets/icons/goldspiral.png" alt="" />
                  <img className="cf-coin-center" src="/assets/icons/coin.png" height={58} width={58} alt="" />
                </div>

                <div className="cf-slider-block">
                  <div className="cf-slider-wrap">
                    <input
                      className="cf-range"
                      type="range"
                      min={100}
                      max={maxSlider}
                      step={100}
                      value={Math.min(maxSlider, depositAmt)}
                      onChange={(e) => setDepositAmt(Number(e.target.value))}
                      style={{
                        background: `linear-gradient(to right, #FCA31E 0%, #FCA31E ${sliderPct}%, rgba(252,163,30,0.22) ${sliderPct}%, rgba(252,163,30,0.22) 100%)`,
                      }}
                    />
                  </div>
                  <div className="cf-slider-ticks">
                    <span>MIN 100</span>
                    <span>BAL {formatGems(Math.floor(user?.balance || 0))}</span>
                  </div>
                </div>

                <div className="cf-stake-input-row">
                  <div className="cost cf-selected-gems">
                    <img src="/assets/icons/coin.png" height={14} alt="" />
                    <input
                      className="cf-gems-input"
                      type="number"
                      min={100}
                      value={depositAmt}
                      onChange={(e) => setDepositAmt(Math.max(0, Number(e.target.value)))}
                    />
                  </div>
                  <button
                    type="button"
                    className="bevel-purple cf-max-only-btn"
                    onClick={() => {
                      if (user) {
                        setDepositAmt(Math.max(100, Math.floor(user.balance)));
                        playSound('click', 0.3);
                      }
                    }}
                  >
                    MAX
                  </button>
                </div>
              </div>

              {(() => {
                const projTotal = Math.max(1, (state?.total || 0) + depositAmt);
                const projMine = depositAmt + (myEntry?.amount || 0);
                const projChance = Math.min(100, (projMine / projTotal) * 100);
                return (
                  <div className="cf-duel-preview">
                    <div className="cf-preview-top">
                      <span className="cf-preview-title">POT PROJECTION</span>
                      <span className="cf-fair-tag">TICKET WEIGHTED</span>
                    </div>

                    <div className="cf-jp-meter-card">
                      <div className="cf-jp-meter-head">
                        <div className="cf-jp-player">
                          <img className="cf-duel-avatar" src={mcAvatarUrl(user?.username || 'Steve', 36)} alt="" />
                          <div>
                            <div className="cf-duel-role">{user?.username || 'YOU'}</div>
                            <div className="cf-jp-sub">Projected Win Share</div>
                          </div>
                        </div>
                        <div className="cf-jp-pct">{projChance.toFixed(2)}%</div>
                      </div>
                      <div className="cf-jp-bar-track">
                        <div className="cf-jp-bar-fill" style={{ width: `${Math.max(2, projChance)}%` }} />
                      </div>
                    </div>

                    <div className="cf-duel-metrics">
                      <div className="cf-metric-cell">
                        <span className="cf-metric-k">NEW POT</span>
                        <span className="cf-metric-v gold">
                          <img src="/assets/icons/coin.png" height={12} alt="" />
                          {formatGems((state?.total || 0) + depositAmt)}
                        </span>
                      </div>
                      <div className="cf-metric-cell">
                        <span className="cf-metric-k">YOUR ENTRY</span>
                        <span className="cf-metric-v">
                          <img src="/assets/icons/coin.png" height={12} alt="" />
                          {formatGems(projMine)}
                        </span>
                      </div>
                      <div className="cf-metric-cell">
                        <span className="cf-metric-k">NEW TICKETS</span>
                        <span className="cf-metric-v green">+{formatGems(Math.floor(depositAmt * 100))}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="cf-create-footer">
              <div className="cf-footer-info">DEPOSIT AMOUNT</div>
              <div className="cost" style={{ height: 30, padding: '0 12px' }}>
                <img src="/assets/icons/coin.png" height={15} alt="" />
                <span>
                  {formatGems(depositAmt)}
                  <span className="gray">{formatCents(depositAmt)}</span>
                </span>
              </div>
              <div className="cf-footer-bar" />
              <button type="button" className="bevel-gold cf-done-btn" onClick={joinPot}>
                JOIN POT
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
};
