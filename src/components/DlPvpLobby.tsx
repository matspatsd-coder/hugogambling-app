import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { dlSfx } from '../utils/dlSfx';
import { Avatar } from './Avatar';
import { LevelBadge } from './LevelBadge';
import { LiveBetsTable } from './LiveBetsTable';

export type DlPvpKind = 'rps' | 'roulette' | 'uno' | 'pool';

interface DlPvpLobbyProps {
  kind: DlPvpKind;
  routeBase: string;
  title: string;
  subtitle: string;
  icon: string;
  rulesHint: string;
  previewNode?: React.ReactNode;
  maxSelectablePlayers?: number;
  winnerTakesAll?: boolean;
}

export const DlPvpLobby: React.FC<DlPvpLobbyProps> = ({
  kind,
  routeBase,
  title,
  subtitle,
  icon,
  rulesHint,
  previewNode,
  maxSelectablePlayers,
  winnerTakesAll,
}) => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();

  const [betStr, setBetStr] = useState('100,000');
  const [playerCount, setPlayerCount] = useState(maxSelectablePlayers ? 4 : 2);
  const [lobbies, setLobbies] = useState<any[]>([]);
  const [live, setLive] = useState<any[]>([]);
  const [recent, setRecent] = useState<any[]>([]);
  const [tab, setTab] = useState<'open' | 'live' | 'recent'>('open');
  const [busy, setBusy] = useState(false);

  const loadLobbies = useCallback(() => {
    apiFetch(`/api/dl-pvp/${kind}/lobbies`)
      .then((d) => {
        setLobbies(d.lobbies || []);
        setLive(d.live || []);
        setRecent(d.recent || []);
      })
      .catch(() => {});
  }, [apiFetch, kind]);

  useEffect(() => {
    loadLobbies();
  }, [loadLobbies]);

  useEffect(() => {
    return subscribeWs('dl-pvp:update', (msg: any) => {
      if (msg?.kind === kind) loadLobbies();
    });
  }, [subscribeWs, kind, loadLobbies]);

  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const seats = maxSelectablePlayers ? playerCount : 2;
  const estPayout = winnerTakesAll ? Math.floor(betAmount * seats) : Math.floor(betAmount * 2 * 0.94);

  async function createMatch(vsBot: boolean) {
    if (!user) return setAuthModalOpen(true);
    if (betAmount < 10) return toast('Enter a valid stake (min 10 Gems).', 'error');
    if (busy) return;
    setBusy(true);
    dlSfx.chip();
    try {
      const payload: any = { amount: betAmount, vsBot };
      if (maxSelectablePlayers) payload.maxPlayers = playerCount;
      const d = await apiFetch(`/api/dl-pvp/${kind}/create`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      navigate(`${routeBase}/${d.game.game_id}`);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function joinMatch(gameId: string) {
    if (!user) return setAuthModalOpen(true);
    if (busy) return;
    setBusy(true);
    dlSfx.chip();
    try {
      const d = await apiFetch(`/api/dl-pvp/${kind}/join`, {
        method: 'POST',
        body: JSON.stringify({ game_id: gameId }),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      navigate(`${routeBase}/${gameId}`);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function callBot(gameId: string) {
    if (!user || busy) return;
    setBusy(true);
    dlSfx.click();
    try {
      await apiFetch(`/api/dl-pvp/${kind}/bot`, {
        method: 'POST',
        body: JSON.stringify({ game_id: gameId, fillAll: true }),
      });
      navigate(`${routeBase}/${gameId}`);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const list = tab === 'open' ? lobbies : tab === 'live' ? live : recent;

  return (
    <div className="xg-page dlp-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src={icon} width={26} height={26} alt="" />
          <h1>{title}</h1>
          <span className="xg-rtp-pill">{subtitle}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="xg-chip">
            <span className="hr-bets-live-dot" />
            <strong>{lobbies.length}</strong> OPEN · <strong>{live.length}</strong> LIVE
          </span>
          <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
            PROVABLY FAIR
          </Link>
        </div>
      </div>

      {/* Main Split: Clean Left Stake Panel + Big Right Lobby/Preview Arena */}
      <div className="dlp-grid">
        {/* Left Stake & Launch Controls */}
        <div className="dlp-panel">
          <div className="dlp-panel-top">
            <div className="dlp-panel-kicker">
              <img src={icon} width={16} height={16} alt="" />
              <span>{maxSelectablePlayers ? `MULTIPLAYER SETUP (2–${maxSelectablePlayers}P)` : '1v1 MATCH SETUP'}</span>
            </div>
            <p className="dlp-panel-desc">{rulesHint}</p>

            {/* Clean Segmented Gem Bet Input */}
            <div className="ck-ref-bet-block" style={{ marginTop: 6 }}>
              <div className="ck-ref-bet-head">
                <span className="ck-ref-bet-lbl">Stake Per Player</span>
                {user && (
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
                    disabled={busy}
                    onChange={(e) => setBetStr(e.target.value)}
                    onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 100000))}
                  />
                </div>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={busy}
                  onClick={() => setBetStr(formatGemsInputDisplay(betAmount + 100_000))}
                >
                  +100K
                </button>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={busy}
                  onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, Math.floor(betAmount / 2))))}
                >
                  1/2
                </button>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={busy}
                  onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, betAmount * 2)))}
                >
                  2x
                </button>
              </div>
            </div>

            {maxSelectablePlayers && (
              <div className="dlp-seat-picker">
                <div className="dlp-seat-picker-head">
                  <span>TABLE SEATS (PLAYERS + BOTS)</span>
                  <strong className="gold">{playerCount} PLAYERS</strong>
                </div>
                <div className="dlp-seat-grid">
                  {Array.from({ length: maxSelectablePlayers - 1 }, (_, i) => i + 2).map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={busy}
                      className={`dlp-seat-opt ${playerCount === n ? 'active' : ''}`}
                      onClick={() => {
                        dlSfx.click();
                        setPlayerCount(n);
                      }}
                    >
                      {n}P
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="dlp-pot-card mn-gold-bg">
              <div className="dlp-pot-row">
                <span>{winnerTakesAll ? `WINNER TAKES ALL (${seats}x)` : 'WINNER TAKES (1.88x)'}</span>
                <span className="dlp-rtp-chip">{winnerTakesAll ? '100% POT' : '94% RTP'}</span>
              </div>
              <div className="dlp-pot-val">
                <img src="/assets/icons/coin.png" width={18} height={18} alt="" />
                <strong>{formatGems(estPayout)}</strong>
              </div>
            </div>
          </div>

          <div className="dlp-panel-actions">
            <button
              type="button"
              className="bevel-gold dlp-cta-main"
              disabled={busy}
              onClick={() => void createMatch(true)}
            >
              {seats > 2 ? `⚡ PLAY VS ${seats - 1} BOTS NOW` : '⚡ PLAY VS BOT NOW'}
            </button>
            <button
              type="button"
              className="bevel-purple dlp-cta-sub"
              disabled={busy}
              onClick={() => void createMatch(false)}
            >
              {seats > 2 ? `CREATE OPEN ${seats}P LOBBY (PVP + BOTS)` : 'CREATE OPEN PVP LOBBY'}
            </button>
            {maxSelectablePlayers && (
              <div className="dlp-mix-hint">
                Open a lobby so friends can join — fill remaining seats with bots anytime!
              </div>
            )}
          </div>
        </div>

        {/* Right Lobby List & Visual Showcase */}
        <div className="dlp-stage">
          <div className="dlp-tabs-bar">
            <div className="dl-filter-pills">
              <button
                type="button"
                className={`dl-filter-btn ${tab === 'open' ? 'active' : ''}`}
                onClick={() => setTab('open')}
              >
                OPEN LOBBIES ({lobbies.length})
              </button>
              <button
                type="button"
                className={`dl-filter-btn ${tab === 'live' ? 'active' : ''}`}
                onClick={() => setTab('live')}
              >
                LIVE MATCHES ({live.length})
              </button>
              <button
                type="button"
                className={`dl-filter-btn ${tab === 'recent' ? 'active' : ''}`}
                onClick={() => setTab('recent')}
              >
                RECENT ({recent.length})
              </button>
            </div>
          </div>

          {list.length === 0 ? (
            <div className="dlp-empty">
              {previewNode}
              <h2>
                {tab === 'open'
                  ? `NO OPEN ${title} LOBBIES YET`
                  : tab === 'live'
                    ? `NO LIVE ${title} MATCHES RIGHT NOW`
                    : `NO RECENT ${title} MATCHES YET`}
              </h2>
              <p>{rulesHint}</p>
              <div className="dlp-empty-btns">
                <button
                  type="button"
                  className="bevel-gold dlp-empty-cta"
                  disabled={busy}
                  onClick={() => void createMatch(true)}
                >
                  {seats > 2
                    ? `⚡ INSTANT ${seats}P TABLE VS ${seats - 1} BOTS (${formatGems(betAmount)} GEMS)`
                    : `⚡ INSTANT MATCH VS BOT (${formatGems(betAmount)} GEMS)`}
                </button>
              </div>
            </div>
          ) : (
            <div className="dlp-list">
              {list.map((g) => {
                const maxP = g.max_players || g.players?.length || 2;
                const seatedList = (g.players || []).filter(Boolean);
                const seatedCount = g.seated_count ?? seatedList.length;
                const openCount = Math.max(0, maxP - seatedCount);
                const botCount = seatedList.filter((p: any) => p.is_bot).length;
                const humanCount = seatedList.length - botCount;
                const isCreator = Boolean(g.is_creator);
                const isSeated = Boolean(g.is_seated);
                const p0 = g.players?.[0];
                const p1 = g.players?.[1];
                const winIdx = g.result?.winner;
                const winnerPlayer = winIdx !== null && winIdx !== undefined ? g.players?.[winIdx] : null;
                return (
                  <div key={g.game_id} className={`dlp-row state-${g.status}`}>
                    {maxP > 2 ? (
                      <div className="dlp-row-multi">
                        <div className="dlp-row-multi-top">
                          <span className="dlp-seat-badge">
                            {seatedCount}/{maxP} SEATS
                          </span>
                          <span className="dlp-multi-sub">
                            {humanCount} Player{humanCount === 1 ? '' : 's'}
                            {botCount > 0 ? ` · ${botCount} Bot${botCount === 1 ? '' : 's'}` : ''}
                            {openCount > 0 && g.status === 'waiting' ? ` · ${openCount} Open` : ''}
                          </span>
                          {g.status === 'finished' && winnerPlayer && (
                            <span className="dlp-winner-chip">🏆 {winnerPlayer.username} WON ALL</span>
                          )}
                        </div>
                        <div className="dlp-avatar-strip">
                          {seatedList.slice(0, 7).map((pl: any, idx: number) => (
                            <div
                              key={`${g.game_id}-p-${idx}`}
                              className={`dlp-mini-chip ${winIdx === pl.side ? 'won' : ''}`}
                              title={`${pl.username}${pl.is_bot ? ' (BOT)' : ''}`}
                            >
                              <Avatar username={pl.username} xp={pl.xp || 0} size={24} />
                              <span>{pl.username}</span>
                              {pl.is_bot && <i className="dl-bot-tag">BOT</i>}
                            </div>
                          ))}
                          {seatedList.length > 7 && (
                            <span className="dlp-mini-more">+{seatedList.length - 7} more</span>
                          )}
                          {g.status === 'waiting' && openCount > 0 && (
                            <span className="dlp-mini-open">+{openCount} Open</span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="dlp-row-players">
                        <div className={`dlp-row-p ${winIdx === 0 ? 'won' : ''}`}>
                          <Avatar username={p0?.username || '?'} xp={p0?.xp || 0} size={36} />
                          <div>
                            <strong>{p0?.username || 'Player'}</strong>
                            <LevelBadge xp={p0?.xp || 0} />
                          </div>
                        </div>
                        <span className="dl-vs-chip">VS</span>
                        <div className={`dlp-row-p ${!p1 ? 'open' : ''} ${winIdx === 1 ? 'won' : ''}`}>
                          {p1 ? (
                            <>
                              <Avatar username={p1.username} xp={p1.xp || 0} size={36} />
                              <div>
                                <strong>{p1.username}</strong>
                                {p1.is_bot ? <span className="dl-bot-tag">BOT</span> : <LevelBadge xp={p1.xp || 0} />}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="dl-seat-plus">+</div>
                              <div>
                                <strong style={{ color: '#9f96df' }}>Open Seat</strong>
                                <span className="dl-seat-pill-sub">WAITING</span>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="dlp-row-right">
                      <div className="dl-card-prize">
                        <span className="dl-prize-lbl">
                          {winnerTakesAll ? `WINNER TAKES ALL (${maxP}x)` : 'WIN POT'}
                        </span>
                        <div className="dl-prize-val gold">
                          <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
                          <strong>{formatGems(g.payout)}</strong>
                        </div>
                        <span className="dl-prize-buyin">Stake {formatGems(g.bet)}</span>
                      </div>
                      <div className="dl-row-actions">
                        {g.status === 'waiting' && isCreator && openCount > 0 && (
                          <button
                            type="button"
                            className="bevel-gold dl-row-btn"
                            disabled={busy}
                            onClick={() => void callBot(g.game_id)}
                          >
                            {openCount > 1 ? `⚡ FILL ${openCount} BOTS` : '⚡ CALL BOT'}
                          </button>
                        )}
                        {g.status === 'waiting' && !isSeated && openCount > 0 && (
                          <button
                            type="button"
                            className="bevel-gold dl-row-btn"
                            disabled={busy}
                            onClick={() => void joinMatch(g.game_id)}
                          >
                            JOIN ({formatGems(g.bet)})
                          </button>
                        )}
                        <button
                          type="button"
                          className="bevel-purple dl-row-btn"
                          onClick={() => navigate(`${routeBase}/${g.game_id}`)}
                        >
                          {g.status === 'finished' ? 'VIEW' : 'ENTER'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};

export const DlPvpWaitingRoom: React.FC<{
  kind: DlPvpKind;
  routeBase: string;
  title: string;
  game: any;
  onRefresh: () => void;
}> = ({ kind, routeBase, title, game, onRefresh }) => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();
  const [busy, setBusy] = useState(false);

  const players: any[] = Array.isArray(game?.players) ? game.players : [null, null];
  const maxPlayers = game?.max_players || players.length || 2;
  const isMulti = maxPlayers > 2;
  const seatedCount = players.filter(Boolean).length;
  const openCount = Math.max(0, maxPlayers - seatedCount);
  const botCount = players.filter((p) => p?.is_bot).length;
  const humanCount = seatedCount - botCount;
  const isCreator = Boolean(game?.is_creator || game?.you === 0);
  const isSeated = game?.you !== null && game?.you !== undefined;
  const p0 = players[0];

  async function addBots(fillAll: boolean) {
    setBusy(true);
    dlSfx.click();
    try {
      await apiFetch(`/api/dl-pvp/${kind}/bot`, {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id, fillAll, count: 1 }),
      });
      onRefresh();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function removeBot(side: number) {
    if (busy) return;
    setBusy(true);
    dlSfx.click();
    try {
      await apiFetch(`/api/dl-pvp/${kind}/remove-bot`, {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id, side }),
      });
      onRefresh();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function startEarly() {
    if (busy) return;
    setBusy(true);
    dlSfx.click();
    try {
      await apiFetch(`/api/dl-pvp/${kind}/start`, {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id }),
      });
      onRefresh();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function joinGame() {
    if (!user) return setAuthModalOpen(true);
    setBusy(true);
    dlSfx.chip();
    try {
      const d = await apiFetch(`/api/dl-pvp/${kind}/join`, {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id }),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      onRefresh();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function leaveGame() {
    if (busy) return;
    setBusy(true);
    dlSfx.click();
    try {
      const d = await apiFetch(`/api/dl-pvp/${kind}/leave`, {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id }),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      toast('Left lobby — stake refunded.', 'success');
      navigate(routeBase);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function cancelGame() {
    setBusy(true);
    dlSfx.click();
    try {
      const d = await apiFetch(`/api/dl-pvp/${kind}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id }),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      toast('Match cancelled and all stakes refunded.', 'success');
      navigate(routeBase);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const firstOpenSeat = players.findIndex((p) => !p);

  return (
    <div className="dlp-wait-card">
      <div className="dlp-wait-badge">
        {isMulti
          ? `WAITING ROOM · ${seatedCount}/${maxPlayers} SEATS (${humanCount} PLAYER${humanCount === 1 ? '' : 'S'} · ${botCount} BOT${botCount === 1 ? '' : 'S'})`
          : 'WAITING FOR OPPONENT'}
      </div>
      <h2>
        {title} · #{String(game.game_id).slice(-5).toUpperCase()}
      </h2>

      {isMulti ? (
        <div className="dlp-wait-grid" style={{ ['--cols' as any]: maxPlayers >= 6 ? 5 : maxPlayers }}>
          {players.map((pl, idx) => (
            <div key={idx} className={`dlp-wait-slot ${pl ? (pl.is_bot ? 'bot' : 'human') : 'open'}`}>
              <span className="dlp-wait-slot-num">#{idx + 1}</span>
              {pl ? (
                <>
                  <Avatar username={pl.username} xp={pl.xp || 0} size={46} />
                  <strong className="dlp-wait-slot-name">{pl.username}</strong>
                  <div className="dlp-wait-slot-tags">
                    {idx === 0 && <span className="dlp-host-tag">HOST</span>}
                    {game.you === idx && <span className="dl-you-tag">YOU</span>}
                    {pl.is_bot ? <span className="dl-bot-tag">BOT</span> : <LevelBadge xp={pl.xp || 0} />}
                  </div>
                  {isCreator && pl.is_bot && (
                    <button
                      type="button"
                      className="dlp-kick-bot"
                      disabled={busy}
                      title="Remove bot to free seat for a player"
                      onClick={() => void removeBot(idx)}
                    >
                      ×
                    </button>
                  )}
                </>
              ) : (
                <>
                  <div className="dl-empty-avatar" style={{ width: 46, height: 46, fontSize: 18 }}>
                    +
                  </div>
                  <strong style={{ color: '#9f96df', fontSize: 12 }}>Open Seat</strong>
                  <span className="dl-open-sub">{formatGems(game.bet)}</span>
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="dlp-wait-vs">
          <div className="dlp-wait-seat">
            <Avatar username={p0?.username || '?'} xp={p0?.xp || 0} size={64} />
            <strong>{p0?.username || 'Host'}</strong>
            <LevelBadge xp={p0?.xp || 0} />
          </div>
          <div className="dl-preview-vs">VS</div>
          <div className="dlp-wait-seat open">
            <div className="dl-empty-avatar" style={{ width: 64, height: 64 }}>?</div>
            <strong style={{ color: '#9f96df' }}>Open Seat</strong>
            <span className="dl-open-sub">Stake {formatGems(game.bet)}</span>
          </div>
        </div>
      )}

      <div className="dlp-wait-pot">
        <span>{kind === 'uno' ? `WINNER TAKES ALL (${maxPlayers}x)` : 'WINNER TAKES'}</span>
        <img src="/assets/icons/coin.png" width={18} height={18} alt="" />
        <strong className="gold">{formatGems(game.payout)} GEMS</strong>
      </div>

      <div className="dlp-wait-actions">
        {isCreator ? (
          <>
            {openCount > 0 && (
              <button
                type="button"
                className="bevel-gold dlp-wait-btn"
                disabled={busy}
                onClick={() => void addBots(true)}
              >
                {openCount > 1 ? `⚡ FILL ${openCount} BOTS & START` : '⚡ CALL BOT TO START'}
              </button>
            )}
            {isMulti && openCount > 1 && (
              <button
                type="button"
                className="bevel-purple dlp-wait-btn"
                disabled={busy}
                onClick={() => void addBots(false)}
              >
                + ADD 1 BOT
              </button>
            )}
            {isMulti && seatedCount >= 2 && openCount > 0 && (
              <button
                type="button"
                className="bevel-light dlp-wait-btn"
                style={{ color: '#59e878', borderColor: 'rgba(89,232,120,0.4)' }}
                disabled={busy}
                onClick={() => void startEarly()}
              >
                ▶ START NOW ({seatedCount}P · {formatGems(game.bet * seatedCount)})
              </button>
            )}
            <button
              type="button"
              className="bevel-purple dlp-wait-btn"
              onClick={() => {
                navigator.clipboard?.writeText(window.location.href).catch(() => {});
                toast('Invite link copied! Friends can join right away.', 'success');
              }}
            >
              COPY INVITE LINK
            </button>
            <button type="button" className="bevel dlp-wait-btn" disabled={busy} onClick={() => void cancelGame()}>
              {humanCount > 1 ? 'CANCEL & REFUND ALL' : 'CANCEL & REFUND'}
            </button>
          </>
        ) : !isSeated && openCount > 0 ? (
          <button type="button" className="bevel-gold dlp-wait-btn" disabled={busy} onClick={() => void joinGame()}>
            JOIN SEAT #{firstOpenSeat + 1} ({formatGems(game.bet)} GEMS)
          </button>
        ) : isSeated ? (
          <>
            <span className="dlp-seated-pill">✓ SEATED AT #{(game.you ?? 0) + 1} · WAITING FOR HOST</span>
            <button type="button" className="bevel dlp-wait-btn" disabled={busy} onClick={() => void leaveGame()}>
              LEAVE &amp; REFUND
            </button>
          </>
        ) : (
          <Link to={routeBase} className="bevel-purple dlp-wait-btn">
            BACK TO LOBBY
          </Link>
        )}
      </div>
    </div>
  );
};
