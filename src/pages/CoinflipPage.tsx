import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents, mcAvatarUrl, rarityTier } from '../utils/format';
import { playSound } from '../utils/sound';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import './CoinflipPage.css';

/* Clean 60fps 3D Fire-H / Ice-H Coinflip Spin Animation (zero legacy R video!) */
const CoinflipHSpin: React.FC<{ side: 'fire' | 'ice'; onEnded: () => void }> = ({ side, onEnded }) => {
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;

  useEffect(() => {
    const t = window.setTimeout(() => endedRef.current(), 4100);
    return () => window.clearTimeout(t);
  }, [side]);

  return (
    <div className="cf-coin3d-stage" aria-label={`Coinflip spinning to ${side}`}>
      <div className={`cf-coin3d-body to-${side}`}>
        <div className="cf-coin3d-face front">
          <img src="/assets/icons/firecoin.svg" width={128} height={128} alt="Fire H" draggable={false} />
        </div>
        <div className="cf-coin3d-rim" />
        <div className="cf-coin3d-face back">
          <img src="/assets/icons/icecoin.svg" width={128} height={128} alt="Ice H" draggable={false} />
        </div>
      </div>
    </div>
  );
};

type FilterMode = 'all' | 'joinable' | 'ended';

export const CoinflipPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();
  const [coinflips, setCoinflips] = useState<any[]>([]);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [sortBy, setSortBy] = useState<'date' | 'price'>('date');
  const [createOpen, setCreateOpen] = useState(false);
  const [side, setSide] = useState<'fire' | 'ice'>('fire');
  const [amount, setAmount] = useState(50_000);
  const [spectateCf, setSpectateCf] = useState<any>(null);
  const [animName, setAnimName] = useState<string | null>(null);
  const [animPlaying, setAnimPlaying] = useState(false);
  const [now, setNow] = useState(Date.now());
  const playedFlipIdsRef = useRef<Set<string>>(new Set());

  const triggerFlipAnim = useCallback((cf: any) => {
    if (!cf?.winnerSide) return;
    const variant = Math.floor(Math.random() * 3) + 1;
    setAnimName(`${cf.winnerSide}${variant}`);
    setAnimPlaying(true);
    playSound('spin_tick', 0.65);
  }, []);

  useEffect(() => {
    apiFetch('/api/coinflips')
      .then((d) => setCoinflips(d.coinflips || []))
      .catch(() => {});

    const unsub = subscribeWs('coinflip:update', (p) => {
      const list = p.coinflips || [];
      setCoinflips(list);
      setSpectateCf((curr: any) => {
        if (!curr) return curr;
        const updated = list.find((c: any) => c.id === curr.id);
        return updated || curr;
      });
    });

    const t = setInterval(() => setNow(Date.now()), 100);
    return () => {
      unsub();
      clearInterval(t);
    };
  }, [apiFetch, subscribeWs]);

  // Automatically launch Fire/Ice AlphaAnimation right when the 5s countdown finishes!
  useEffect(() => {
    if (!spectateCf) return;
    if (spectateCf.status === 'flipping' && spectateCf.winnerSide) {
      const flipAt = Number(spectateCf.flipAt || 0);
      if (now >= flipAt && !playedFlipIdsRef.current.has(spectateCf.id)) {
        playedFlipIdsRef.current.add(spectateCf.id);
        triggerFlipAnim(spectateCf);
      }
    }
  }, [spectateCf, now, triggerFlipAnim]);

  async function handleCreate() {
    if (!user) return setAuthModalOpen(true);
    const cleanAmt = Math.max(50, Math.floor(Number(amount) || 50));
    try {
      const d = await apiFetch('/api/coinflips/create', {
        method: 'POST',
        body: JSON.stringify({ side, amount: cleanAmt }),
      });
      setBalanceLocal(d.balance);
      setCreateOpen(false);
      setSpectateCf(d.coinflip);
      setAnimName(null);
      setAnimPlaying(false);
      toast(`Created ${formatGems(cleanAmt)} Gems ${side.toUpperCase()} coinflip!`, 'success');
      playSound('click', 0.55);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function handleJoin(cf: any, withBot: boolean) {
    if (!user) return setAuthModalOpen(true);
    try {
      const d = await apiFetch(`/api/coinflips/${cf.id}/${withBot ? 'bot' : 'join'}`, { method: 'POST' });
      if (d.balance !== undefined) setBalanceLocal(d.balance);
      setSpectateCf(d.coinflip);
      setAnimName(null);
      setAnimPlaying(false);
      playSound('tick', 0.55);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  const filtered = coinflips.filter((cf) => {
    if (filterMode === 'joinable') return cf.status === 'waiting';
    if (filterMode === 'ended') return cf.status === 'ended';
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === 'price') return b.amount - a.amount;
    if (a.status === 'waiting' && b.status !== 'waiting') return -1;
    if (a.status !== 'waiting' && b.status === 'waiting') return 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const joinableCount = coinflips.filter((c) => c.status === 'waiting').length;
  const totalPool = coinflips
    .filter((c) => c.status !== 'ended')
    .reduce((s, c) => s + c.amount * (c.fire && c.ice ? 2 : 1), 0);

  const maxSlider = Math.max(50, Math.floor(user?.balance || 1_000_000));
  const sliderPct = Math.min(100, Math.max(0, ((amount - 50) / Math.max(1, maxSlider - 50)) * 100));

  const specIsCounting = Boolean(
    spectateCf &&
      (spectateCf.status === 'countdown' ||
        (spectateCf.status === 'flipping' && now < Number(spectateCf.flipAt || 0)))
  );
  const specEndedReveal = Boolean(spectateCf && spectateCf.status === 'ended' && spectateCf.winnerSide && !animPlaying);
  const specFireLost = Boolean(specEndedReveal && spectateCf.winnerSide === 'ice');
  const specIceLost = Boolean(specEndedReveal && spectateCf.winnerSide === 'fire');
  const specFireWon = Boolean(specEndedReveal && spectateCf.winnerSide === 'fire');
  const specIceWon = Boolean(specEndedReveal && spectateCf.winnerSide === 'ice');
  const specIsOwner = Boolean(spectateCf && user && spectateCf[spectateCf.ownerSide]?.id === user.id);

  return (
    <div className="cf-page">
      {/* 1:1 Header Bar */}
      <div className="cf-header">
        <div className="cf-header-section">
          <p className="cf-title">
            <img src="/assets/icons/coin2.svg" height={18} alt="" />
            COINFLIP
          </p>

          <div className="cost cf-pool-cost">
            <img src="/assets/icons/coin.png" height={15} alt="" />
            <p>
              {formatGems(totalPool)}
              <span className="gray">{formatCents(totalPool)}</span>
            </p>
          </div>

          {(['all', 'joinable', 'ended'] as FilterMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`cf-toggle ${filterMode === mode ? 'active' : ''}`}
              onClick={() => {
                setFilterMode(mode);
                playSound('click', 0.3);
              }}
            >
              <span className="cf-toggle-box">
                <span className="cf-toggle-dot" />
              </span>
              <span>{mode.toUpperCase()}</span>
            </button>
          ))}
        </div>

        <div className="cf-header-section right">
          <div className="cf-sort">
            <button
              type="button"
              className={sortBy === 'date' ? 'active' : ''}
              onClick={() => {
                setSortBy('date');
                playSound('click', 0.3);
              }}
            >
              SORT BY DATE
            </button>
            <button
              type="button"
              className={sortBy === 'price' ? 'active' : ''}
              onClick={() => {
                setSortBy('price');
                playSound('click', 0.3);
              }}
            >
              SORT BY PRICE
            </button>
          </div>

          <p className="cf-stat">
            {coinflips.length} <span className="green">GAMES</span>
          </p>
          <p className="cf-stat">
            {joinableCount} <span className="green">JOINABLE</span>
          </p>

          <button
            type="button"
            className="bevel-gold cf-create-btn"
            onClick={() => {
              playSound('click', 0.4);
              user ? setCreateOpen(true) : setAuthModalOpen(true);
            }}
          >
            CREATE NEW
          </button>
        </div>
      </div>

      <div className="cf-divider" />

      {/* 1:1 Coinflip Lobby Rows */}
      <div className="cf-list">
        {sorted.length === 0 ? (
          <div className="cf-empty">No coinflips in this filter yet. Create one to start flipping!</div>
        ) : (
          sorted.map((cf) => {
            const ownerSide: 'fire' | 'ice' = cf.ownerSide || (cf.fire ? 'fire' : 'ice');
            const oppSide: 'fire' | 'ice' = ownerSide === 'fire' ? 'ice' : 'fire';
            const ownerUser = cf[ownerSide];
            const oppUser = cf[oppSide];
            const isOwner = Boolean(user && ownerUser?.id === user.id);
            const tier = rarityTier(cf.amount * 2);
            const countSec = Math.max(1, Math.ceil(((cf.flipAt || now) - now) / 1000));

            return (
              <div key={cf.id} className="cf-preview-row">
                {/* Owner Side Coin + Avatar + Name */}
                <div className="cf-row-user">
                  <img
                    src={ownerSide === 'fire' ? '/assets/icons/firecoin.svg' : '/assets/icons/icecoin.svg'}
                    height={35}
                    width={35}
                    alt={ownerSide}
                  />
                  {ownerUser && <Avatar username={ownerUser.username} xp={ownerUser.xp} size={42} />}
                  <p className="cf-row-username">{ownerUser?.username || 'Player'}</p>
                </div>

                {/* Exact CoinflipItem Rarity Badge + Opponent Preview */}
                <div className="cf-row-items">
                  <div className={`cf-item-badge ${tier}`}>
                    <img src="/assets/icons/fancycoin.png" height={35} width={35} alt="Gems" />
                  </div>
                  <div className="cf-vs-tag">
                    <span className="gold bold">VS</span>
                    {oppUser ? (
                      <>
                        <Avatar username={oppUser.username} xp={oppUser.xp} size={24} />
                        <span style={{ color: '#fff', maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {oppUser.username}
                        </span>
                        <img
                          src={oppSide === 'fire' ? '/assets/icons/firecoin.svg' : '/assets/icons/icecoin.svg'}
                          height={20}
                          width={20}
                          alt={oppSide}
                        />
                      </>
                    ) : (
                      <span>WAITING...</span>
                    )}
                  </div>
                </div>

                {/* Pot Cost Pill */}
                <div className="cost cf-row-cost">
                  <img src="/assets/icons/coin.png" height={15} alt="" />
                  <p>
                    {formatGems(cf.amount * 2)}
                    <span className="gray">{formatCents(cf.amount * 2)}</span>
                  </p>
                </div>

                {/* Controls / Winner Pill + Eye View */}
                <div className="cf-row-controls">
                  {cf.status === 'waiting' ? (
                    <>
                      {!isOwner && (
                        <button
                          type="button"
                          className="bevel-gold cf-join-btn"
                          onClick={() => handleJoin(cf, false)}
                        >
                          JOIN
                        </button>
                      )}
                      {isOwner && (
                        <button
                          type="button"
                          className="bevel-purple cf-bot-btn"
                          onClick={() => handleJoin(cf, true)}
                        >
                          CALL BOT
                        </button>
                      )}
                    </>
                  ) : cf.status === 'countdown' || cf.status === 'flipping' ? (
                    <div className="cf-countdown-pill">
                      {now < Number(cf.flipAt || 0) ? `FLIPPING ${countSec}s` : 'FLIPPING...'}
                    </div>
                  ) : (
                    <div className={`cf-winner-pill ${cf.winnerSide === 'fire' ? 'fire' : 'ice'}`}>
                      <img
                        src={cf.winnerSide === 'fire' ? '/assets/icons/firecoin.svg' : '/assets/icons/icecoin.svg'}
                        height={20}
                        width={20}
                        alt=""
                      />
                      <p>{cf[cf.winnerSide]?.username || cf.winnerSide?.toUpperCase()}</p>
                    </div>
                  )}

                  <button
                    type="button"
                    className="bevel-light cf-view-btn"
                    title="View Coinflip"
                    onClick={() => {
                      playSound('click', 0.35);
                      setSpectateCf(cf);
                      setAnimName(null);
                      setAnimPlaying(false);
                    }}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="8" viewBox="0 0 13 8" fill="#ADA3EF">
                      <path d="M6.5 0C4.01621 0 1.76378 1.3589 0.101718 3.56612C-0.0339061 3.74696 -0.0339061 3.99959 0.101718 4.18042C1.76378 6.3903 4.01621 7.74921 6.5 7.74921C8.98379 7.74921 11.2362 6.3903 12.8983 4.18308C13.0339 4.00225 13.0339 3.74962 12.8983 3.56878C11.2362 1.3589 8.98379 0 6.5 0ZM6.67817 6.60305C5.02941 6.70676 3.66784 5.34786 3.77156 3.69643C3.85665 2.33487 4.96026 1.23126 6.32183 1.14616C7.97059 1.04245 9.33216 2.40135 9.22844 4.05278C9.14069 5.41168 8.03708 6.51529 6.67817 6.60305ZM6.59573 5.34254C5.70752 5.39839 4.97356 4.66708 5.03206 3.77887C5.07727 3.0449 5.67295 2.45187 6.40692 2.404C7.29512 2.34816 8.02909 3.07947 7.97059 3.96768C7.92272 4.7043 7.32704 5.29733 6.59573 5.34254Z" />
                    </svg>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ==================================================================
          1:1 CREATE COINFLIP MODAL (Portaled to document.body)
          ================================================================== */}
      {createOpen &&
        createPortal(
          <div className="cf-modal-backdrop" onClick={() => setCreateOpen(false)}>
          <div className="cf-create-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cf-create-header">
              <button
                type="button"
                className="cf-exit-btn bevel-light"
                onClick={() => setCreateOpen(false)}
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
                COINFLIP CREATION
              </p>

              {/* Overlapping Fire / Ice Side Pills */}
              <button
                type="button"
                className={`cf-color-btn red ${side === 'fire' ? 'active' : ''}`}
                onClick={() => {
                  setSide('fire');
                  playSound('click', 0.35);
                }}
              >
                <img className="cf-color-coin" src="/assets/icons/firecoin.svg" height={42} width={42} alt="Fire" />
                <span className="cf-coinname">FIRE</span>
              </button>

              <button
                type="button"
                className={`cf-color-btn blue ${side === 'ice' ? 'active' : ''}`}
                onClick={() => {
                  setSide('ice');
                  playSound('click', 0.35);
                }}
              >
                <img className="cf-color-coin" src="/assets/icons/icecoin.svg" height={42} width={42} alt="Ice" />
                <span className="cf-coinname">ICE</span>
              </button>

              <div className="cf-min-pill">
                <span>MINIMUM</span>
                <img src="/assets/icons/coin.png" height={13} alt="" />
                <span className="white">50</span>
              </div>
            </div>

            <div className="cf-create-body">
              {/* Left: Sleek Stake Vault with ONLY MAX button */}
              <div className={`cf-stake-vault ${side}`}>
                <div className="cf-coin-stage">
                  <div className={`cf-vault-aura ${side}`} />
                  <img className="cf-spiral" src="/assets/icons/goldspiral.png" alt="" />
                  <img className="cf-coin-center" src="/assets/icons/coin.png" height={58} width={58} alt="" />
                </div>

                <div className="cf-slider-block">
                  <div className="cf-slider-wrap">
                    <input
                      className="cf-range"
                      type="range"
                      min={50}
                      max={maxSlider}
                      step={50}
                      value={Math.min(maxSlider, amount)}
                      onChange={(e) => setAmount(Number(e.target.value))}
                      style={{
                        background: `linear-gradient(to right, #FCA31E 0%, #FCA31E ${sliderPct}%, rgba(252,163,30,0.22) ${sliderPct}%, rgba(252,163,30,0.22) 100%)`,
                      }}
                    />
                  </div>
                  <div className="cf-slider-ticks">
                    <span>MIN 50</span>
                    <span>BAL {formatGems(Math.floor(user?.balance || 0))}</span>
                  </div>
                </div>

                <div className="cf-stake-input-row">
                  <div className="cost cf-selected-gems">
                    <img src="/assets/icons/coin.png" height={14} alt="" />
                    <input
                      className="cf-gems-input"
                      type="number"
                      min={50}
                      value={amount}
                      onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))}
                    />
                  </div>
                  <button
                    type="button"
                    className="bevel-purple cf-max-only-btn"
                    onClick={() => {
                      if (user) {
                        setAmount(Math.max(50, Math.floor(user.balance)));
                        playSound('click', 0.3);
                      }
                    }}
                  >
                    MAX
                  </button>
                </div>
              </div>

              {/* Right: Clean Live 1v1 Duel Preview Card */}
              <div className="cf-duel-preview">
                <div className="cf-preview-top">
                  <span className="cf-preview-title">DUEL PREVIEW</span>
                  <span className="cf-fair-tag">50/50 PROVABLY FAIR</span>
                </div>

                <div className="cf-duel-stage">
                  <div className={`cf-duel-fighter ${side}`}>
                    <div className="cf-duel-avatar-wrap">
                      <img
                        className="cf-duel-avatar"
                        src={mcAvatarUrl(user?.username || 'Steve', 52)}
                        alt=""
                      />
                      <img
                        className="cf-duel-side-icon"
                        src={side === 'fire' ? '/assets/icons/firecoin.svg' : '/assets/icons/icecoin.svg'}
                        width={22}
                        height={22}
                        alt={side}
                      />
                    </div>
                    <div className="cf-duel-meta">
                      <span className="cf-duel-role">{user?.username || 'YOU'}</span>
                      <span className={`cf-duel-side-label ${side}`}>{side === 'fire' ? 'FIRE SIDE' : 'ICE SIDE'}</span>
                    </div>
                    <div className="cf-duel-stake">
                      <img src="/assets/icons/coin.png" height={12} alt="" />
                      <span>{formatGems(amount)}</span>
                    </div>
                  </div>

                  <div className="cf-duel-vs">
                    <span>VS</span>
                  </div>

                  <div className={`cf-duel-fighter opp ${side === 'fire' ? 'ice' : 'fire'}`}>
                    <div className="cf-duel-avatar-wrap opp">
                      <span className="cf-duel-q">?</span>
                      <img
                        className="cf-duel-side-icon"
                        src={side === 'fire' ? '/assets/icons/icecoin.svg' : '/assets/icons/firecoin.svg'}
                        width={22}
                        height={22}
                        alt={side === 'fire' ? 'ice' : 'fire'}
                      />
                    </div>
                    <div className="cf-duel-meta">
                      <span className="cf-duel-role">OPPONENT</span>
                      <span className={`cf-duel-side-label ${side === 'fire' ? 'ice' : 'fire'}`}>
                        {side === 'fire' ? 'ICE SIDE' : 'FIRE SIDE'}
                      </span>
                    </div>
                    <div className="cf-duel-stake">
                      <img src="/assets/icons/coin.png" height={12} alt="" />
                      <span>{formatGems(amount)}</span>
                    </div>
                  </div>
                </div>

                <div className="cf-duel-metrics">
                  <div className="cf-metric-cell">
                    <span className="cf-metric-k">TOTAL POT</span>
                    <span className="cf-metric-v gold">
                      <img src="/assets/icons/coin.png" height={12} alt="" />
                      {formatGems(amount * 2)}
                    </span>
                  </div>
                  <div className="cf-metric-cell">
                    <span className="cf-metric-k">WIN CHANCE</span>
                    <span className="cf-metric-v green">50.0%</span>
                  </div>
                  <div className="cf-metric-cell">
                    <span className="cf-metric-k">MATCH</span>
                    <span className="cf-metric-v">Player / Bot</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="cf-create-footer">
              <div className="cf-footer-info">TOTAL AMOUNT</div>
              <div className="cost" style={{ height: 30, padding: '0 12px' }}>
                <img src="/assets/icons/coin.png" height={15} alt="" />
                <span>
                  {formatGems(amount)}
                  <span className="gray">{formatCents(amount)}</span>
                </span>
              </div>
              <div className="cf-footer-bar" />
              <button type="button" className="bevel-gold cf-done-btn" onClick={handleCreate}>
                CREATE
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* ==================================================================
          1:1 SPECTATE / FLIP ARENA MODAL (Portaled to document.body)
          ================================================================== */}
      {spectateCf &&
        createPortal(
          <div className="cf-modal-backdrop" onClick={() => setSpectateCf(null)}>
          <div className="cf-spectate-modal" onClick={(e) => e.stopPropagation()}>
            {/* Header with Protruding 125px Avatars & 165px Center Stage */}
            <div className="cf-spec-header">
              {/* Left: Fire Player */}
              <div className={`cf-spec-user ${specFireLost ? 'loser' : ''}`}>
                <div className="cf-spec-name">
                  {spectateCf.fire ? (
                    <>
                      <LevelBadge xp={spectateCf.fire.xp} />
                      <p>{spectateCf.fire.username}</p>
                    </>
                  ) : (
                    <p style={{ color: '#837ec1' }}>Waiting...</p>
                  )}
                </div>

                <div className={`cf-spec-avatar-wrap ${specFireWon ? 'winner-glow' : ''}`}>
                  {spectateCf.fire ? (
                    <img
                      className="cf-spec-avatar-img"
                      src={mcAvatarUrl(spectateCf.fire.username, 96)}
                      onError={(e) => ((e.target as HTMLImageElement).src = '/assets/icons/anon.png')}
                      alt={spectateCf.fire.username}
                    />
                  ) : (
                    <span className="cf-spec-nouser">?</span>
                  )}
                  <img
                    className="cf-spec-coin-badge"
                    src="/assets/icons/firecoin.svg"
                    height={35}
                    width={35}
                    alt="Fire"
                  />
                </div>

                <p className="cf-spec-percent">{spectateCf.fire && spectateCf.ice ? '50.00%' : spectateCf.fire ? '100.00%' : '0.00%'}</p>
              </div>

              {/* Center 165px Flip Circle */}
              <div
                className={`cf-spec-center ${
                  specIsCounting
                    ? 'countdown-ring'
                    : specFireWon
                    ? 'winner-fire'
                    : specIceWon
                    ? 'winner-ice'
                    : ''
                }`}
              >
                {specIsCounting ? (
                  <span className="cf-countdown-num">
                    {Math.max(1, Math.ceil((Number(spectateCf.flipAt || now) - now) / 1000))}
                  </span>
                ) : animName ? (
                  <CoinflipHSpin
                    side={animName.startsWith('ice') ? 'ice' : 'fire'}
                    onEnded={() => {
                      setAnimPlaying(false);
                      playSound('win', 0.8);
                    }}
                  />
                ) : spectateCf.status === 'ended' && spectateCf.winnerSide ? (
                  <img
                    className="cf-winner-coin-pop"
                    src={spectateCf.winnerSide === 'fire' ? '/assets/icons/firecoin.svg' : '/assets/icons/icecoin.svg'}
                    height={108}
                    width={108}
                    alt={spectateCf.winnerSide}
                  />
                ) : (
                  <span className="gold bold" style={{ fontSize: 28, letterSpacing: '0.06em' }}>
                    VS
                  </span>
                )}
              </div>

              {/* Right: Ice Player */}
              <div className={`cf-spec-user right ${specIceLost ? 'loser' : ''}`}>
                <p className="cf-spec-percent">{spectateCf.fire && spectateCf.ice ? '50.00%' : spectateCf.ice ? '100.00%' : '0.00%'}</p>

                <div className={`cf-spec-avatar-wrap ${specIceWon ? 'winner-glow' : ''}`}>
                  {spectateCf.ice ? (
                    <img
                      className="cf-spec-avatar-img"
                      src={mcAvatarUrl(spectateCf.ice.username, 96)}
                      onError={(e) => ((e.target as HTMLImageElement).src = '/assets/icons/anon.png')}
                      alt={spectateCf.ice.username}
                    />
                  ) : (
                    <span className="cf-spec-nouser">?</span>
                  )}
                  <img
                    className="cf-spec-coin-badge left"
                    src="/assets/icons/icecoin.svg"
                    height={35}
                    width={35}
                    alt="Ice"
                  />
                </div>

                <div className="cf-spec-name">
                  {spectateCf.ice ? (
                    <>
                      <p>{spectateCf.ice.username}</p>
                      <LevelBadge xp={spectateCf.ice.xp} />
                    </>
                  ) : (
                    <p style={{ color: '#837ec1' }}>Waiting...</p>
                  )}
                </div>
              </div>
            </div>

            {/* 2-Column Gems / Join Arena */}
            <div className="cf-user-items">
              {/* Fire Side Column */}
              <div className={`cf-side-col ${specFireLost ? 'loser' : ''}`}>
                {spectateCf.fire ? (
                  <div className="cf-gems-stack-card">
                    <p>Gems</p>
                    <div className="cf-coin-stage">
                      <img className="cf-spiral" src="/assets/icons/goldspiral.png" alt="" />
                      <img className="cf-coin-center" src="/assets/icons/coin.png" height={60} width={60} alt="" />
                    </div>
                    <div className="cost" style={{ minHeight: 28, padding: '0 10px' }}>
                      <img src="/assets/icons/coin.png" height={14} alt="" />
                      <p>
                        {formatGems(spectateCf.amount)}
                        <span className="gray">{formatCents(spectateCf.amount)}</span>
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="cf-join-panel">
                    <p>Waiting for Fire opponent...</p>
                    <div className="cf-join-panel-btns">
                      {!specIsOwner && (
                        <button
                          type="button"
                          className="bevel-gold cf-join-modal-btn"
                          onClick={() => handleJoin(spectateCf, false)}
                        >
                          JOIN ({formatGems(spectateCf.amount)})
                        </button>
                      )}
                      {specIsOwner && (
                        <button
                          type="button"
                          className="bevel-purple cf-join-modal-btn"
                          onClick={() => handleJoin(spectateCf, true)}
                        >
                          CALL BOT
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Ice Side Column */}
              <div className={`cf-side-col ${specIceLost ? 'loser' : ''}`}>
                {spectateCf.ice ? (
                  <div className="cf-gems-stack-card">
                    <p>Gems</p>
                    <div className="cf-coin-stage">
                      <img className="cf-spiral" src="/assets/icons/goldspiral.png" alt="" />
                      <img className="cf-coin-center" src="/assets/icons/coin.png" height={60} width={60} alt="" />
                    </div>
                    <div className="cost" style={{ minHeight: 28, padding: '0 10px' }}>
                      <img src="/assets/icons/coin.png" height={14} alt="" />
                      <p>
                        {formatGems(spectateCf.amount)}
                        <span className="gray">{formatCents(spectateCf.amount)}</span>
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="cf-join-panel">
                    <p>Waiting for Ice opponent...</p>
                    <div className="cf-join-panel-btns">
                      {!specIsOwner && (
                        <button
                          type="button"
                          className="bevel-gold cf-join-modal-btn"
                          onClick={() => handleJoin(spectateCf, false)}
                        >
                          JOIN ({formatGems(spectateCf.amount)})
                        </button>
                      )}
                      {specIsOwner && (
                        <button
                          type="button"
                          className="bevel-purple cf-join-modal-btn"
                          onClick={() => handleJoin(spectateCf, true)}
                        >
                          CALL BOT
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {specEndedReveal && (
              <div className="cf-winner-banner">
                <img
                  src={spectateCf.winnerSide === 'fire' ? '/assets/icons/firecoin.svg' : '/assets/icons/icecoin.svg'}
                  height={20}
                  alt=""
                />
                <span>
                  {spectateCf[spectateCf.winnerSide]?.username} WON{' '}
                  {formatGems(Math.floor(spectateCf.amount * 2 * 0.96))} GEMS!
                </span>
              </div>
            )}

            {/* Provably Fair Footer */}
            <div className="cf-spec-footer">
              <p className="cf-seed">
                <span className="gold bold">SERVER SEED HASH: </span>
                {spectateCf.serverSeedHash || '—'}
              </p>
              <span>Game ID: #{spectateCf.id}</span>
              {spectateCf.status === 'ended' && spectateCf.clientSeed && (
                <span style={{ color: '#59e878', fontWeight: 700 }}>
                  EOS: {spectateCf.clientSeed.slice(0, 14)}...
                </span>
              )}
              <button type="button" className="bevel-light cf-close-btn" onClick={() => setSpectateCf(null)}>
                CLOSE
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
};
