import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound } from '../utils/sound';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';

// Exact 4-Digit Slot-Reel Dice (DuelsDice.vue: STRIP = 50, staggered [0.55, 0.70, 0.85, 1.00], DOMMatrixReadOnly 16ms ticks!)
const STRIP_DIGITS = Array.from({ length: 50 }, (_, i) => i % 10);
const REEL_STAGGER = [0.55, 0.7, 0.85, 1.0];

const MODE_OPTIONS: Array<{ count: 2 | 3 | 4 | 5; label: string; sub: string; mult: string }> = [
  { count: 2, label: '1v1', sub: '50.0% WIN', mult: '1.80x' },
  { count: 3, label: '3-WAY', sub: '33.3% WIN', mult: '2.70x' },
  { count: 4, label: '4-WAY', sub: '25.0% WIN', mult: '3.60x' },
  { count: 5, label: '5-WAY', sub: '20.0% WIN', mult: '4.50x' },
];

const DuelsSlotDice: React.FC<{
  roll: number | null; // 0..9999
  rolling: boolean;
  landed: boolean;
  stepMs: number;
  won: boolean;
  size?: 'lg' | 'md' | 'sm';
}> = ({ roll, rolling, landed, stepMs, won, size = 'lg' }) => {
  const [triggered, setTriggered] = useState(false);
  const lastStripRef = useRef<HTMLDivElement | null>(null);
  const lastTickDigitRef = useRef(-1);
  const lastTickTimeRef = useRef(0);

  const digits = useMemo(() => {
    const val = Math.max(0, Math.min(9999, Math.floor(roll ?? 0)));
    const str = String(val).padStart(4, '0');
    return [Number(str[0]), Number(str[1]), Number(str[2]), Number(str[3])];
  }, [roll]);

  useEffect(() => {
    if (rolling && roll !== null) {
      setTriggered(false);
      const id = requestAnimationFrame(() => {
        requestAnimationFrame(() => setTriggered(true));
      });
      return () => cancelAnimationFrame(id);
    } else if (landed && roll !== null) {
      setTriggered(true);
    } else {
      setTriggered(false);
    }
  }, [rolling, landed, roll]);

  // Exact 16ms DOMMatrixReadOnly tick tracker firing `dp_tick` with 45ms cooldown!
  useEffect(() => {
    if (!rolling || !triggered) return;
    lastTickDigitRef.current = -1;
    const iv = window.setInterval(() => {
      const el = lastStripRef.current;
      if (!el) return;
      const mat = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      const fallbackH = size === 'lg' ? 72 : size === 'md' ? 58 : 48;
      const cellH = el.firstElementChild ? (el.firstElementChild as HTMLElement).offsetHeight || fallbackH : fallbackH;
      const curDigit = Math.floor(Math.abs(mat.m42) / Math.max(1, cellH));
      const now = performance.now();
      if (curDigit !== lastTickDigitRef.current && now - lastTickTimeRef.current >= 45) {
        lastTickDigitRef.current = curDigit;
        lastTickTimeRef.current = now;
        playSound('dp_tick', 0.5);
      }
    }, 16);
    return () => window.clearInterval(iv);
  }, [rolling, triggered, size]);

  const landDurMs = Math.max(1200, stepMs - 650);

  return (
    <div className={`dl-dice size-${size} ${won ? 'won' : landed ? 'landed' : rolling ? 'rolling' : ''}`}>
      {[0, 1, 2, 3].map((idx) => {
        const targetPos = 30 + digits[idx] + (idx % 2 === 0 ? 10 : 0);
        const dur = rolling ? Math.round(landDurMs * REEL_STAGGER[idx]) : 0;
        const yPct = triggered && roll !== null ? `-${(targetPos / 50) * 100}%` : '0%';
        return (
          <React.Fragment key={idx}>
            {idx === 2 && <span className="dl-dice-dot">.</span>}
            <div className="dl-dice-reel">
              <div
                ref={idx === 3 ? lastStripRef : undefined}
                className="dl-dice-strip"
                style={{
                  transform: `translate3d(0, ${yPct}, 0)`,
                  transition:
                    triggered && rolling
                      ? `transform ${dur}ms cubic-bezier(0.12, 0.8, 0.18, 1)`
                      : 'none',
                }}
              >
                {STRIP_DIGITS.map((d, sIdx) => (
                  <span key={sIdx} className="dl-dice-cell">
                    {roll === null && !rolling ? '–' : d}
                  </span>
                ))}
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};

export const DuelsPage: React.FC = () => {
  const { id: routeDuelId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();

  const [duels, setDuels] = useState<any[]>([]);
  const [activeDuel, setActiveDuel] = useState<any>(null);
  const [betStr, setBetStr] = useState('10,000');
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4 | 5>(2);
  const [filterTab, setFilterTab] = useState<'all' | 'open' | 'live' | 'completed'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'pot'>('newest');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [fairOpen, setFairOpen] = useState(false);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 80);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    apiFetch('/api/duels')
      .then((d) => setDuels(d.duels || []))
      .catch(() => {});
  }, [apiFetch]);

  useEffect(() => {
    if (!routeDuelId) {
      setActiveDuel(null);
      return;
    }
    apiFetch(`/api/duels/${routeDuelId}`)
      .then((d) => setActiveDuel(d.duel || null))
      .catch(() => setActiveDuel(null));
  }, [routeDuelId, apiFetch]);

  useEffect(() => {
    return subscribeWs('duels:update', (msg: any) => {
      const updated = msg?.duel;
      if (!updated?.id) return;
      setDuels((prev) => {
        const exists = prev.some((x) => x.id === updated.id);
        return exists ? prev.map((x) => (x.id === updated.id ? updated : x)) : [updated, ...prev].slice(0, 40);
      });
      setActiveDuel((cur: any) => (cur && cur.id === updated.id ? updated : cur));
    });
  }, [subscribeWs]);

  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const estWinnerPayout = Math.floor(betAmount * playerCount * 0.9);
  const modeMult = (playerCount * 0.9).toFixed(2);

  async function createDuel(customAmount?: number, customPlayers?: 2 | 3 | 4 | 5, autoCallBots = false) {
    if (!user) return setAuthModalOpen(true);
    const amt = typeof customAmount === 'number' ? customAmount : betAmount;
    const cnt = customPlayers ?? playerCount;
    if (amt < 1) return toast('Enter a valid buy-in amount.', 'error');
    setBusy(true);
    try {
      const d = await apiFetch('/api/duels/create', {
        method: 'POST',
        body: JSON.stringify({ amount: amt, playerCount: cnt }),
      });
      setBalanceLocal(d.balance);
      playSound('click', 0.45);
      if (autoCallBots && d.duel?.id) {
        const botRes = await apiFetch(`/api/duels/${d.duel.id}/bot`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        if (botRes?.duel) setActiveDuel(botRes.duel);
      }
      navigate(`/duels/${d.duel.id}`);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function joinDuel(duelId: string) {
    if (!user) return setAuthModalOpen(true);
    setBusy(true);
    try {
      const d = await apiFetch(`/api/duels/${duelId}/join`, { method: 'POST' });
      setBalanceLocal(d.balance);
      playSound('click', 0.45);
      navigate(`/duels/${d.duel.id}`);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function callBots(duelId: string, slot?: number) {
    if (!user) return setAuthModalOpen(true);
    setBusy(true);
    try {
      await apiFetch(`/api/duels/${duelId}/bot`, {
        method: 'POST',
        body: JSON.stringify(typeof slot === 'number' ? { slot } : {}),
      });
      playSound('click', 0.45);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  /* ===================== LIVE MATCH ARENA VIEW (/duels/:id) ===================== */
  if (routeDuelId && activeDuel) {
    const isCreator = Boolean(user && activeDuel.creatorId === user.id);
    const alreadyIn = Boolean(user && (activeDuel.seats || []).some((s: any) => s && s.id === user.id));
    const countdownLeft = activeDuel.countdownEndsAt ? Math.max(0, activeDuel.countdownEndsAt - now) : 0;
    const countdownPct = activeDuel.state === 'countdown' ? Math.max(0, Math.min(1, countdownLeft / 3500)) : 0;
    const stepMs = activeDuel.rollStepMs || 3000;
    const rollElapsed = activeDuel.rollStartedAt ? Math.max(0, now - activeDuel.rollStartedAt) : 0;
    const activeRollSeat = activeDuel.state === 'rolling' ? Math.floor(rollElapsed / stepMs) : -1;

    // Determine currently leading landed seat during an active roll
    let leadingSeatIdx = -1;
    let highestLandedRoll = -1;
    if (activeDuel.state === 'rolling' && Array.isArray(activeDuel.rolls)) {
      for (let i = 0; i < Math.min(activeRollSeat, activeDuel.playerCount); i++) {
        if (activeDuel.rolls[i] >= highestLandedRoll) {
          highestLandedRoll = activeDuel.rolls[i];
          leadingSeatIdx = i;
        }
      }
    }

    const diceSize: 'lg' | 'md' | 'sm' =
      activeDuel.playerCount <= 2 ? 'lg' : activeDuel.playerCount === 3 ? 'md' : 'sm';
    const avatarSize = activeDuel.playerCount <= 2 ? 78 : activeDuel.playerCount === 3 ? 64 : 54;
    const filledSeats = (activeDuel.seats || []).filter(Boolean).length;

    return (
      <div className="xg-page dl-page">
        <div className="dl-arena-shell">
          {/* Unified Arena Header Bar */}
          <div className="dl-arena-header">
            <div className="dl-arena-left">
              <button
                type="button"
                className="bevel dl-back-btn"
                onClick={() => navigate('/duels')}
              >
                ← LOBBY
              </button>
              <div className="dl-arena-title-wrap">
                <img src="/assets/icons/duels.svg" width={24} height={24} alt="" />
                <div>
                  <h1>DICE DUEL #{activeDuel.id.slice(-5).toUpperCase()}</h1>
                  <div className="dl-arena-sub">
                    <span>{activeDuel.playerCount === 2 ? '1v1 SHOWDOWN' : `${activeDuel.playerCount}-WAY BATTLE`}</span>
                    <span>•</span>
                    <span>BUY-IN {formatGems(activeDuel.amount)} GEMS</span>
                    <span>•</span>
                    <span>{filledSeats}/{activeDuel.playerCount} SEATS</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="dl-arena-right">
              <div className="dl-arena-pot-box mn-gold-bg">
                <div className="dl-pot-icon-box">
                  <img src="/assets/icons/coin.png" width={18} height={18} alt="" />
                </div>
                <div className="dl-pot-text">
                  <span>WINNER TAKES</span>
                  <strong className="gold">{formatGems(activeDuel.payout)}</strong>
                </div>
              </div>

              {activeDuel.state === 'created' && isCreator && (
                <button
                  type="button"
                  className="bevel-gold dl-header-cta"
                  disabled={busy}
                  onClick={() => void callBots(activeDuel.id)}
                >
                  ⚡ CALL BOTS
                </button>
              )}

              <button
                type="button"
                className="bevel-purple dl-fair-btn"
                onClick={() => setFairOpen((v) => !v)}
              >
                {fairOpen ? 'HIDE FAIRNESS' : 'PROVABLY FAIR'}
              </button>
            </div>
          </div>

          {/* Phase Banner + EOS Progress Bar */}
          <div className={`dl-phase-strip state-${activeDuel.state}`}>
            <div className="dl-phase-content">
              <span className={`dl-phase-dot state-${activeDuel.state}`} />
              {activeDuel.state === 'created' && (
                <span className="gold bold">
                  WAITING FOR CHALLENGERS — INVITE PLAYERS OR CLICK CALL BOTS TO ROLL IMMEDIATELY
                </span>
              )}
              {activeDuel.state === 'countdown' && (
                <span className="gold bold">
                  EOS BLOCK #{activeDuel.eosBlockNum} LOCKED · REELS SPINNING IN {(countdownLeft / 1000).toFixed(1)}s
                </span>
              )}
              {activeDuel.state === 'rolling' && (
                <span className="green bold">
                  ROLLING SEAT #{Math.min(activeDuel.playerCount, activeRollSeat + 1)} OF {activeDuel.playerCount} · HIGHEST ROLL WINS {formatGems(activeDuel.payout)} GEMS!
                </span>
              )}
              {activeDuel.state === 'completed' && (
                <span className="green bold">
                  🏆 {activeDuel.winnerName} WON THE DUEL WITH {(activeDuel.rolls?.[activeDuel.winnerIndex] / 100).toFixed(2)} (+{formatGems(activeDuel.payout)} GEMS)!
                </span>
              )}
            </div>
            {activeDuel.state === 'countdown' && (
              <div className="dl-countdown-bar">
                <i style={{ transform: `scaleX(${countdownPct.toFixed(3)})` }} />
              </div>
            )}
          </div>

          {/* Cinematic Seat Arena Cards Grid */}
          <div className="dl-seats-wrap">
            {activeDuel.playerCount === 2 && <div className="dl-vs-orb">VS</div>}

            <div
              className={`dl-seats-grid players-${activeDuel.playerCount}`}
              style={{ gridTemplateColumns: `repeat(${activeDuel.playerCount}, minmax(0, 1fr))` }}
            >
              {(activeDuel.seats || []).map((seat: any, idx: number) => {
                const isSeatRolling = activeDuel.state === 'rolling' && idx === activeRollSeat;
                const isSeatLanded =
                  activeDuel.state === 'completed' || (activeDuel.state === 'rolling' && idx < activeRollSeat);
                const isWinner = activeDuel.state === 'completed' && activeDuel.winnerIndex === idx;
                const isLoser = activeDuel.state === 'completed' && activeDuel.winnerIndex !== idx;
                const isLeading = activeDuel.state === 'rolling' && idx === leadingSeatIdx;
                const rollVal = activeDuel.rolls ? activeDuel.rolls[idx] : null;

                return (
                  <div
                    key={idx}
                    className={`dl-seat-card ${!seat ? 'open' : ''} ${isSeatRolling ? 'rolling' : ''} ${
                      isWinner ? 'won' : isLoser ? 'lost' : ''
                    } ${isLeading ? 'leading' : ''}`}
                  >
                    <div className="dl-seat-top-meta">
                      <span className="dl-seat-idx">SEAT #{idx + 1}</span>
                      {isWinner ? (
                        <span className="dl-state-pill won">👑 WINNER</span>
                      ) : isSeatRolling ? (
                        <span className="dl-state-pill rolling">ROLLING...</span>
                      ) : isLeading ? (
                        <span className="dl-state-pill leading">★ HIGHEST</span>
                      ) : isLoser ? (
                        <span className="dl-state-pill lost">DEFEATED</span>
                      ) : seat ? (
                        <span className="dl-state-pill ready">LOCKED IN</span>
                      ) : (
                        <span className="dl-state-pill open">OPEN</span>
                      )}
                    </div>

                    <div className="dl-seat-head">
                      <div className={`dl-avatar-pedestal ${isWinner ? 'won' : isSeatRolling ? 'rolling' : ''}`}>
                        {seat ? (
                          <Avatar username={seat.username} xp={seat.xp || 0} anon={Boolean(seat.anon)} size={avatarSize} />
                        ) : (
                          <div className="dl-empty-avatar" style={{ width: avatarSize, height: avatarSize }}>
                            +
                          </div>
                        )}
                      </div>

                      {seat ? (
                        <div className="dl-seat-identity">
                          <strong className="white">{seat.username}</strong>
                          {seat.isBot ? <span className="dl-bot-tag">HOUSE BOT</span> : <LevelBadge xp={seat.xp || 0} />}
                        </div>
                      ) : (
                        <div className="dl-seat-identity">
                          <strong style={{ color: '#9f96df' }}>WAITING FOR PLAYER</strong>
                          <span className="dl-open-sub">Buy-in {formatGems(activeDuel.amount)} Gems</span>
                        </div>
                      )}
                    </div>

                    {/* Huge 3D Metallic 4-Digit Slot Reel Dice */}
                    <div className="dl-dice-stage">
                      <DuelsSlotDice
                        roll={isSeatRolling || isSeatLanded ? rollVal : null}
                        rolling={isSeatRolling}
                        landed={isSeatLanded}
                        stepMs={stepMs}
                        won={isWinner}
                        size={diceSize}
                      />
                      <span className="dl-dice-caption">
                        {isSeatRolling
                          ? 'SPINNING EOS ROLL...'
                          : isSeatLanded && rollVal !== null
                            ? `FINAL SCORE · ${(rollVal / 100).toFixed(2)} / 99.99`
                            : 'RANGE 00.00 – 99.99'}
                      </span>
                    </div>

                    <div className="dl-seat-footer">
                      {!seat && activeDuel.state === 'created' ? (
                        isCreator ? (
                          <button
                            type="button"
                            className="bevel-gold dl-seat-btn"
                            disabled={busy}
                            onClick={() => void callBots(activeDuel.id, idx)}
                          >
                            ⚡ CALL BOT TO SEAT
                          </button>
                        ) : !alreadyIn ? (
                          <button
                            type="button"
                            className="bevel-gold dl-seat-btn"
                            disabled={busy}
                            onClick={() => void joinDuel(activeDuel.id)}
                          >
                            JOIN SEAT · {formatGems(activeDuel.amount)}
                          </button>
                        ) : (
                          <span className="dl-wait-lbl">Waiting for opponent...</span>
                        )
                      ) : isWinner ? (
                        <div className="dl-win-pill">
                          <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
                          <span>+{formatGems(activeDuel.payout)} GEMS</span>
                        </div>
                      ) : (
                        <span className="dl-wait-lbl">
                          Stake: {formatGems(activeDuel.amount)} Gems
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Completed Match Quick Rematch Footer */}
          {activeDuel.state === 'completed' && (
            <div className="dl-arena-footer">
              <div className="dl-arena-footer-info">
                <span>Ready for another roll?</span>
                <strong className="white">
                  {activeDuel.playerCount === 2 ? '1v1' : `${activeDuel.playerCount}P`} · {formatGems(activeDuel.amount)} GEMS
                </strong>
              </div>
              <div className="dl-arena-footer-actions">
                <button
                  type="button"
                  className="bevel-purple dl-footer-btn"
                  disabled={busy}
                  onClick={() =>
                    void createDuel(
                      activeDuel.amount,
                      activeDuel.playerCount as 2 | 3 | 4 | 5,
                      false
                    )
                  }
                >
                  CREATE SAME DUEL
                </button>
                <button
                  type="button"
                  className="bevel-gold dl-footer-btn"
                  disabled={busy}
                  onClick={() =>
                    void createDuel(
                      activeDuel.amount,
                      activeDuel.playerCount as 2 | 3 | 4 | 5,
                      true
                    )
                  }
                >
                  ⚡ INSTANT REMATCH VS BOT
                </button>
              </div>
            </div>
          )}

          {/* Provably Fair Drawer */}
          {fairOpen && (
            <div className="dl-fair-drawer">
              <div><span>GAME ID</span><code>{activeDuel.id}</code></div>
              <div><span>SERVER SEED HASH</span><code>{activeDuel.serverSeedHash}</code></div>
              <div><span>PUBLIC EOS SEED</span><code>{activeDuel.publicSeed || 'Locked when all seats fill'}</code></div>
              <div><span>SERVER SEED</span><code>{activeDuel.serverSeed || 'Revealed when duel completes'}</code></div>
            </div>
          )}
        </div>

        <LiveBetsTable compact />
      </div>
    );
  }

  /* ===================== DICE DUELS LOBBY VIEW (/duels) ===================== */
  const openCount = duels.filter((d) => d.state === 'created').length;
  const liveCount = duels.filter((d) => d.state === 'countdown' || d.state === 'rolling').length;
  const totalPotSum = duels.filter((d) => d.state !== 'completed').reduce((s, d) => s + (d.pot || 0), 0);

  const visibleDuels = duels
    .filter((d) => {
      if (filterTab === 'open') return d.state === 'created';
      if (filterTab === 'live') return d.state === 'countdown' || d.state === 'rolling';
      if (filterTab === 'completed') return d.state === 'completed';
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (sortBy === 'pot') return (b.payout || 0) - (a.payout || 0);
      const rank = (s: string) => (s === 'created' ? 0 : s === 'rolling' || s === 'countdown' ? 1 : 2);
      return rank(a.state) - rank(b.state);
    });

  return (
    <div className="xg-page dl-page">
      {/* Top Game Bar */}
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/duels.svg" width={26} height={26} alt="" />
          <h1>DICE DUELS</h1>
          <span className="xg-rtp-pill">PVP HIGH-ROLL · 90% POT · EOS FAIR</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="xg-chip">
            <span className="hr-bets-live-dot" />
            <strong>{openCount}</strong> OPEN · <strong>{liveCount}</strong> LIVE
          </span>
          <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
            PROVABLY FAIR
          </Link>
        </div>
      </div>

      {/* Flagship HugoGambling Duel Creator Panel */}
      <div className="dl-creator-card">
        <div className="dl-creator-head">
          <div className="dl-creator-head-left">
            <img src="/assets/icons/duels.svg" width={16} height={16} alt="" />
            <span>CREATE A DICE DUEL</span>
            <span className="dl-creator-hint">Highest 4-digit roll (00.00 – 99.99) takes the entire pot</span>
          </div>
          <div className="dl-creator-head-right">
            <span>ACTIVE POT</span>
            <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
            <strong className="gold">{formatGems(totalPotSum)}</strong>
          </div>
        </div>

        <div className="dl-creator-body">
          {/* Buy-in Module (Mines / HugoGambling Bevel Style) */}
          <div className="dl-module">
            <div className="dl-module-head">
              <span>BUY-IN AMOUNT</span>
              <span className="gold">{user ? formatGems(user.balance) : '0'} GEMS</span>
            </div>
            <div className="dl-module-input">
              <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
              <input
                value={betStr}
                onChange={(e) => setBetStr(e.target.value)}
                onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 10000))}
              />
              <button
                type="button"
                className="bevel-light dl-mod-btn"
                onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, Math.floor(betAmount / 2))))}
              >
                1/2
              </button>
              <button
                type="button"
                className="bevel-light dl-mod-btn"
                onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, betAmount * 2)))}
              >
                2X
              </button>
              <button
                type="button"
                className="bevel-light dl-mod-btn"
                onClick={() => user && setBetStr(formatGemsInputDisplay(Math.floor(user.balance)))}
              >
                MAX
              </button>
            </div>
          </div>

          {/* Player Mode Cards */}
          <div className="dl-module">
            <div className="dl-module-head">
              <span>BATTLE MODE</span>
              <span className="green">{modeMult}x PAYOUT</span>
            </div>
            <div className="dl-mode-grid">
              {MODE_OPTIONS.map((m) => (
                <button
                  key={m.count}
                  type="button"
                  className={`dl-mode-card ${playerCount === m.count ? 'active' : ''}`}
                  onClick={() => {
                    setPlayerCount(m.count);
                    playSound('click', 0.3);
                  }}
                >
                  <strong>{m.label}</strong>
                  <span>{m.sub}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Golden Pot Preview */}
          <div className="dl-pot-preview mn-gold-bg">
            <div className="dl-pot-preview-top">
              <span>WINNER TAKES</span>
              <span className="dl-mult-badge">{modeMult}x</span>
            </div>
            <div className="dl-pot-preview-val">
              <img src="/assets/icons/coin.png" width={18} height={18} alt="" />
              <strong>{formatGems(estWinnerPayout)}</strong>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="dl-create-actions">
            <button
              type="button"
              className="bevel-gold dl-create-btn"
              disabled={busy}
              onClick={() => void createDuel(betAmount, playerCount, false)}
            >
              CREATE DUEL
            </button>
            <button
              type="button"
              className="bevel-purple dl-quickbot-btn"
              disabled={busy}
              onClick={() => void createDuel(betAmount, playerCount, true)}
            >
              ⚡ QUICK VS BOT
            </button>
          </div>
        </div>
      </div>

      {/* Main Lobby Arena Frame */}
      <div className="dl-lobby-shell">
        <div className="dl-lobby-toolbar">
          <div className="dl-filter-pills">
            {([
              { id: 'all', label: `ALL DUELS (${duels.length})` },
              { id: 'open', label: `OPEN (${openCount})` },
              { id: 'live', label: `LIVE (${liveCount})` },
              { id: 'completed', label: 'COMPLETED' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                className={`dl-filter-btn ${filterTab === t.id ? 'active' : ''}`}
                onClick={() => setFilterTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="dl-sort-group">
            <button
              type="button"
              className={`dl-sort-btn ${sortBy === 'newest' ? 'active' : ''}`}
              onClick={() => setSortBy('newest')}
            >
              ACTIVE FIRST
            </button>
            <button
              type="button"
              className={`dl-sort-btn ${sortBy === 'pot' ? 'active' : ''}`}
              onClick={() => setSortBy('pot')}
            >
              HIGHEST POT
            </button>
          </div>
        </div>

        <div className="dl-lobby-list">
          {visibleDuels.length === 0 ? (
            <div className="dl-empty-showcase">
              <div className="dl-preview-match">
                <div className="dl-preview-side">
                  <span className="dl-preview-lbl">CHALLENGER</span>
                  <div className="dl-preview-dice win">94.82</div>
                </div>
                <div className="dl-preview-vs">VS</div>
                <div className="dl-preview-side">
                  <span className="dl-preview-lbl">OPPONENT</span>
                  <div className="dl-preview-dice">51.09</div>
                </div>
              </div>

              <h2>
                {filterTab === 'all' ? 'START THE FIRST DICE DUEL' : `NO ${filterTab.toUpperCase()} DUELS RIGHT NOW`}
              </h2>
              <p>
                Pick your buy-in and battle format (1v1 up to 5-Way), then challenge live HugoSMP players or summon an instant House Bot for a provably-fair 4-digit roll showdown.
              </p>

              <div className="dl-empty-steps">
                <div><span>1</span><strong>Pick Buy-In &amp; Mode</strong></div>
                <div><span>2</span><strong>Wait or Call Bots</strong></div>
                <div><span>3</span><strong>Highest Roll Wins 90%</strong></div>
              </div>

              <button
                type="button"
                className="bevel-gold dl-empty-cta"
                disabled={busy}
                onClick={() => void createDuel(betAmount, playerCount, true)}
              >
                ⚡ LAUNCH INSTANT {playerCount === 2 ? '1v1' : `${playerCount}P`} VS BOT ({formatGems(betAmount)} GEMS)
              </button>
            </div>
          ) : (
            visibleDuels.map((d) => {
              const isCreator = Boolean(user && d.creatorId === user.id);
              const alreadyIn = Boolean(user && (d.seats || []).some((s: any) => s && s.id === user.id));
              const statusLabel =
                d.state === 'created'
                  ? 'OPEN'
                  : d.state === 'completed'
                    ? 'ENDED'
                    : 'LIVE';

              return (
                <div key={d.id} className={`dl-battle-card state-${d.state}`}>
                  {/* Mode & Status Badge Column */}
                  <div className="dl-card-mode">
                    <span className="dl-card-mode-tag">
                      {d.playerCount === 2 ? '1v1' : `${d.playerCount}P`}
                    </span>
                    <span className={`dl-card-status state-${d.state}`}>
                      <i /> {statusLabel}
                    </span>
                  </div>

                  {/* Players Matchup Strip */}
                  <div className="dl-battle-seats">
                    {(d.seats || []).map((s: any, idx: number) => {
                      const isWinner = d.state === 'completed' && d.winnerIndex === idx;
                      return (
                        <React.Fragment key={idx}>
                          {idx > 0 && <span className="dl-vs-chip">VS</span>}
                          <div className={`dl-seat-pill ${!s ? 'open' : ''} ${isWinner ? 'won' : ''}`}>
                            {s ? (
                              <Avatar username={s.username} xp={s.xp || 0} anon={Boolean(s.anon)} size={36} />
                            ) : (
                              <div className="dl-seat-plus">+</div>
                            )}
                            <div className="dl-seat-pill-info">
                              <span className="dl-seat-pill-name">
                                {s ? s.username : 'Open Seat'}
                              </span>
                              {d.state === 'completed' && d.rolls ? (
                                <span className={`dl-seat-pill-roll ${isWinner ? 'won' : ''}`}>
                                  {isWinner ? '👑 ' : ''}{(d.rolls[idx] / 100).toFixed(2)}
                                </span>
                              ) : s?.isBot ? (
                                <span className="dl-seat-pill-sub">HOUSE BOT</span>
                              ) : s ? (
                                <span className="dl-seat-pill-sub">READY</span>
                              ) : (
                                <span className="dl-seat-pill-sub">WAITING</span>
                              )}
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>

                  {/* Prize Box + Actions */}
                  <div className="dl-card-right">
                    <div className="dl-card-prize">
                      <span className="dl-prize-lbl">WIN POT</span>
                      <div className="dl-prize-val gold">
                        <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
                        <strong>{formatGems(d.payout)}</strong>
                      </div>
                      <span className="dl-prize-buyin">Buy-in {formatGems(d.amount)}</span>
                    </div>

                    <div className="dl-row-actions">
                      {d.state === 'created' && isCreator && (
                        <button
                          type="button"
                          className="bevel-gold dl-row-btn"
                          disabled={busy}
                          onClick={() => void callBots(d.id)}
                        >
                          ⚡ CALL BOTS
                        </button>
                      )}
                      {d.state === 'created' && !alreadyIn && (
                        <button
                          type="button"
                          className="bevel-gold dl-row-btn"
                          disabled={busy}
                          onClick={() => void joinDuel(d.id)}
                        >
                          JOIN
                        </button>
                      )}
                      <button
                        type="button"
                        className="bevel-purple dl-row-btn"
                        onClick={() => navigate(`/duels/${d.id}`)}
                      >
                        {d.state === 'completed' ? 'REPLAY' : 'ENTER ARENA'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
