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

const DuelsSlotDice: React.FC<{
  roll: number | null; // 0..9999
  rolling: boolean;
  landed: boolean;
  stepMs: number;
  won: boolean;
}> = ({ roll, rolling, landed, stepMs, won }) => {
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
      const cellH = el.firstElementChild ? (el.firstElementChild as HTMLElement).offsetHeight || 46 : 46;
      const curDigit = Math.floor(Math.abs(mat.m42) / Math.max(1, cellH));
      const now = performance.now();
      if (curDigit !== lastTickDigitRef.current && now - lastTickTimeRef.current >= 45) {
        lastTickDigitRef.current = curDigit;
        lastTickTimeRef.current = now;
        playSound('dp_tick', 0.5);
      }
    }, 16);
    return () => window.clearInterval(iv);
  }, [rolling, triggered]);

  const landDurMs = Math.max(1200, stepMs - 650);

  return (
    <div className={`dl-dice ${won ? 'won' : landed ? 'landed' : rolling ? 'rolling' : ''}`}>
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

  async function createDuel() {
    if (!user) return setAuthModalOpen(true);
    if (betAmount < 1) return toast('Enter a valid buy-in amount.', 'error');
    setBusy(true);
    try {
      const d = await apiFetch('/api/duels/create', {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount, playerCount }),
      });
      setBalanceLocal(d.balance);
      playSound('click', 0.45);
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

    return (
      <div className="xg-page">
        <div className="xg-topbar">
          <div className="xg-title-row">
            <button type="button" className="bevel" style={{ height: 34, padding: '0 14px', fontSize: 12, fontWeight: 800 }} onClick={() => navigate('/duels')}>
              ← BACK TO LOBBY
            </button>
            <img src="/assets/icons/duels.svg" width={24} height={24} alt="" />
            <h1>DICE DUEL #{activeDuel.id.slice(-5).toUpperCase()}</h1>
            <span className="xg-rtp-pill">{activeDuel.playerCount === 2 ? '1v1' : `${activeDuel.playerCount} PLAYERS`} · 90% POT</span>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            {activeDuel.state === 'created' && isCreator && (
              <button
                type="button"
                className="bevel-gold"
                style={{ height: 34, padding: '0 16px', fontSize: 12 }}
                disabled={busy}
                onClick={() => void callBots(activeDuel.id)}
              >
                CALL BOTS (FILL ALL)
              </button>
            )}
            <button
              type="button"
              className="bevel-purple"
              style={{ height: 34, padding: '0 14px', fontSize: 12 }}
              onClick={() => setFairOpen((v) => !v)}
            >
              {fairOpen ? 'HIDE FAIRNESS' : 'PROVABLY FAIR'}
            </button>
          </div>
        </div>

        {/* Status Banner + EOS Countdown Bar */}
        <div className="dl-match-status">
          <div className="dl-match-status-row">
            <div>
              {activeDuel.state === 'created' && (
                <span className="gold bold">WAITING FOR PLAYERS — JOIN OR CALL BOTS TO START!</span>
              )}
              {activeDuel.state === 'countdown' && (
                <span className="gold bold">
                  EOS BLOCK #{activeDuel.eosBlockNum} LOCKED · STARTING IN {(countdownLeft / 1000).toFixed(1)}s
                </span>
              )}
              {activeDuel.state === 'rolling' && (
                <span className="green bold">
                  ROLLING SEAT {Math.min(activeDuel.playerCount, activeRollSeat + 1)} OF {activeDuel.playerCount}...
                </span>
              )}
              {activeDuel.state === 'completed' && (
                <span className="green bold">
                  🏆 {activeDuel.winnerName} WON {formatGems(activeDuel.payout)} GEMS!
                </span>
              )}
            </div>
            <div className="dl-pot-badge">
              <span>WINNER GETS</span>
              <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
              <strong className="gold">{formatGems(activeDuel.payout)}</strong>
            </div>
          </div>
          {activeDuel.state === 'countdown' && (
            <div className="dl-countdown-bar">
              <i style={{ transform: `scaleX(${countdownPct.toFixed(3)})` }} />
            </div>
          )}
        </div>

        {/* Dynamic Seat Cards Grid (2..5 players) */}
        <div className="dl-seats-grid" style={{ gridTemplateColumns: `repeat(${activeDuel.playerCount}, minmax(0, 1fr))` }}>
          {(activeDuel.seats || []).map((seat: any, idx: number) => {
            const isSeatRolling = activeDuel.state === 'rolling' && idx === activeRollSeat;
            const isSeatLanded =
              activeDuel.state === 'completed' || (activeDuel.state === 'rolling' && idx < activeRollSeat);
            const isWinner = activeDuel.state === 'completed' && activeDuel.winnerIndex === idx;
            const isLoser = activeDuel.state === 'completed' && activeDuel.winnerIndex !== idx;
            const rollVal = activeDuel.rolls ? activeDuel.rolls[idx] : null;

            return (
              <div
                key={idx}
                className={`dl-seat-card ${!seat ? 'open' : ''} ${isSeatRolling ? 'rolling' : ''} ${
                  isWinner ? 'won' : isLoser ? 'lost' : ''
                }`}
              >
                {isWinner && <div className="dl-crown">👑 WINNER</div>}
                <div className="dl-seat-head">
                  {seat ? (
                    <>
                      <Avatar username={seat.username} xp={seat.xp || 0} anon={Boolean(seat.anon)} size={48} />
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                        <strong className="white">{seat.username}</strong>
                        {seat.isBot ? <span className="dl-bot-tag">BOT</span> : <LevelBadge xp={seat.xp || 0} />}
                      </div>
                    </>
                  ) : (
                    <>
                      <Avatar username="?" size={48} />
                      <strong style={{ color: '#9a92d6' }}>OPEN SEAT #{idx + 1}</strong>
                    </>
                  )}
                </div>

                {/* 4-Digit Slot Reel Dice */}
                <DuelsSlotDice
                  roll={isSeatRolling || isSeatLanded ? rollVal : null}
                  rolling={isSeatRolling}
                  landed={isSeatLanded}
                  stepMs={stepMs}
                  won={isWinner}
                />

                <div className="dl-seat-footer">
                  {!seat && activeDuel.state === 'created' ? (
                    isCreator ? (
                      <button
                        type="button"
                        className="bevel-gold"
                        style={{ width: '100%', height: 34, fontSize: 12 }}
                        disabled={busy}
                        onClick={() => void callBots(activeDuel.id, idx)}
                      >
                        CALL BOT
                      </button>
                    ) : !alreadyIn ? (
                      <button
                        type="button"
                        className="bevel-gold"
                        style={{ width: '100%', height: 34, fontSize: 12 }}
                        disabled={busy}
                        onClick={() => void joinDuel(activeDuel.id)}
                      >
                        JOIN ({formatGems(activeDuel.amount)})
                      </button>
                    ) : (
                      <span className="dl-wait-lbl">Waiting...</span>
                    )
                  ) : isWinner ? (
                    <span className="green bold">+{formatGems(activeDuel.payout)} GEMS</span>
                  ) : (
                    <span className="dl-wait-lbl">Buy-in: {formatGems(activeDuel.amount)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Provably Fair Drawer */}
        {fairOpen && (
          <div className="dl-fair-drawer">
            <div><span>GAME ID</span><code>{activeDuel.id}</code></div>
            <div><span>SERVER SEED HASH</span><code>{activeDuel.serverSeedHash}</code></div>
            <div><span>PUBLIC EOS SEED</span><code>{activeDuel.publicSeed || 'Locked when all seats fill'}</code></div>
            <div><span>SERVER SEED</span><code>{activeDuel.serverSeed || 'Revealed when duel completes'}</code></div>
          </div>
        )}

        <LiveBetsTable />
      </div>
    );
  }

  /* ===================== DICE DUELS LOBBY VIEW (/duels) ===================== */
  const openCount = duels.filter((d) => d.state === 'created').length;
  const totalPotSum = duels.filter((d) => d.state !== 'completed').reduce((s, d) => s + (d.pot || 0), 0);

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/duels.svg" width={24} height={24} alt="" />
          <h1>DICE DUELS</h1>
          <span className="xg-rtp-pill">{openCount} OPEN · POT {formatGems(totalPotSum)} GEMS</span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      {/* Create Duel Bar (4-column HugoGambling styled bar) */}
      <div className="dl-create-bar">
        <div className="xg-field">
          <div className="xg-label">
            <span>BUY-IN AMOUNT</span>
            <span className="gold">{user ? formatGems(user.balance) : '0'} GEMS</span>
          </div>
          <div className="xg-input-row">
            <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
            <input
              value={betStr}
              onChange={(e) => setBetStr(e.target.value)}
              onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 10000))}
            />
            <div className="xg-quick-btns">
              <button type="button" className="xg-qbtn" onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, Math.floor(betAmount / 2))))}>1/2</button>
              <button type="button" className="xg-qbtn" onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, betAmount * 2)))}>2x</button>
              <button type="button" className="xg-qbtn" onClick={() => user && setBetStr(formatGemsInputDisplay(user.balance))}>MAX</button>
            </div>
          </div>
        </div>

        <div className="xg-field">
          <div className="xg-label">
            <span>PLAYERS</span>
            <span className="green">{(100 / playerCount).toFixed(1)}% WIN CHANCE</span>
          </div>
          <div className="xg-pill-grid cols-4">
            {([2, 3, 4, 5] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                className={`xg-pill ${playerCount === cnt ? 'active' : ''}`}
                onClick={() => {
                  setPlayerCount(cnt);
                  playSound('click', 0.3);
                }}
              >
                {cnt === 2 ? '1v1' : `${cnt}P`}
              </button>
            ))}
          </div>
        </div>

        <div className="xg-stat-box" style={{ height: '100%' }}>
          <span>WINNER GETS</span>
          <strong className="gold">
            <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
            {formatGems(estWinnerPayout)}
          </strong>
        </div>

        <button
          type="button"
          className="bevel-gold xg-primary-btn"
          style={{ height: '100%', minHeight: 46 }}
          disabled={busy}
          onClick={() => void createDuel()}
        >
          CREATE DUEL
        </button>
      </div>

      {/* Lobby List */}
      <div className="dl-lobby-list">
        {duels.length === 0 ? (
          <div className="lb-empty-table">
            <img src="/assets/icons/duels.svg" width={28} height={28} alt="" />
            <div>
              <strong>No Dice Duels open yet</strong>
              <p>Create a 1v1, 3P, 4P, or 5P Dice Duel above — invite players or click CALL BOTS anytime!</p>
            </div>
          </div>
        ) : (
          duels.map((d) => {
            const isCreator = Boolean(user && d.creatorId === user.id);
            const alreadyIn = Boolean(user && (d.seats || []).some((s: any) => s && s.id === user.id));
            return (
              <div key={d.id} className={`dl-lobby-row ${d.state}`}>
                <div className="dl-row-seats">
                  {(d.seats || []).map((s: any, idx: number) => (
                    <div key={idx} className={`dl-mini-seat ${d.state === 'completed' && d.winnerIndex === idx ? 'won' : ''}`}>
                      <Avatar username={s ? s.username : '?'} xp={s?.xp || 0} anon={Boolean(s?.anon)} size={32} />
                      <span className="dl-mini-name">{s ? s.username : 'Open'}</span>
                      {d.state === 'completed' && d.rolls && (
                        <span className="dl-mini-roll">{(d.rolls[idx] / 100).toFixed(2)}</span>
                      )}
                    </div>
                  ))}
                </div>

                <div className="dl-row-meta">
                  <span className="xg-rtp-pill">{d.playerCount === 2 ? '1v1' : `${d.playerCount}P`}</span>
                  <div className="dl-row-pot">
                    <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
                    <strong>{formatGems(d.amount)}</strong>
                    <span className="gray" style={{ fontSize: 11 }}>(Win {formatGems(d.payout)})</span>
                  </div>
                </div>

                <div className="dl-row-actions">
                  {d.state === 'created' && isCreator && (
                    <button
                      type="button"
                      className="bevel-gold"
                      style={{ height: 34, padding: '0 14px', fontSize: 12 }}
                      onClick={() => void callBots(d.id)}
                    >
                      CALL BOTS
                    </button>
                  )}
                  {d.state === 'created' && !alreadyIn && (
                    <button
                      type="button"
                      className="bevel-gold"
                      style={{ height: 34, padding: '0 16px', fontSize: 12 }}
                      onClick={() => void joinDuel(d.id)}
                    >
                      JOIN
                    </button>
                  )}
                  <button
                    type="button"
                    className="bevel-purple"
                    style={{ height: 34, padding: '0 14px', fontSize: 12 }}
                    onClick={() => navigate(`/duels/${d.id}`)}
                  >
                    {d.state === 'completed' ? 'VIEW' : 'ARENA'}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <LiveBetsTable />
    </div>
  );
};
