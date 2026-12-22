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
}

export const DlPvpLobby: React.FC<DlPvpLobbyProps> = ({
  kind,
  routeBase,
  title,
  subtitle,
  icon,
  rulesHint,
  previewNode,
}) => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();

  const [betStr, setBetStr] = useState('100,000');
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
  const estPayout = Math.floor(betAmount * 2 * 0.94);

  async function createMatch(vsBot: boolean) {
    if (!user) return setAuthModalOpen(true);
    if (betAmount < 10) return toast('Enter a valid stake (min 10 Gems).', 'error');
    if (busy) return;
    setBusy(true);
    dlSfx.chip();
    try {
      const d = await apiFetch(`/api/dl-pvp/${kind}/create`, {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount, vsBot }),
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
        body: JSON.stringify({ game_id: gameId }),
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
              <span>1v1 MATCH SETUP</span>
            </div>
            <p className="dlp-panel-desc">{rulesHint}</p>

            {/* Clean Segmented Gem Bet Input */}
            <div className="ck-ref-bet-block" style={{ marginTop: 6 }}>
              <div className="ck-ref-bet-head">
                <span className="ck-ref-bet-lbl">Stake Amount</span>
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

            <div className="dlp-pot-card mn-gold-bg">
              <div className="dlp-pot-row">
                <span>WINNER TAKES (1.88x)</span>
                <span className="dlp-rtp-chip">94% RTP</span>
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
              ⚡ PLAY VS BOT NOW
            </button>
            <button
              type="button"
              className="bevel-purple dlp-cta-sub"
              disabled={busy}
              onClick={() => void createMatch(false)}
            >
              CREATE OPEN PVP LOBBY
            </button>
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
                  ⚡ INSTANT MATCH VS BOT ({formatGems(betAmount)} GEMS)
                </button>
              </div>
            </div>
          ) : (
            <div className="dlp-list">
              {list.map((g) => {
                const p0 = g.players?.[0];
                const p1 = g.players?.[1];
                const isMine = Boolean(user && p0 && p0.username === (user.anon ? 'Anonymous' : user.username));
                return (
                  <div key={g.game_id} className={`dlp-row state-${g.status}`}>
                    <div className="dlp-row-players">
                      <div className={`dlp-row-p ${g.result?.winner === 0 ? 'won' : ''}`}>
                        <Avatar username={p0?.username || '?'} xp={p0?.xp || 0} size={36} />
                        <div>
                          <strong>{p0?.username || 'Player'}</strong>
                          <LevelBadge xp={p0?.xp || 0} />
                        </div>
                      </div>
                      <span className="dl-vs-chip">VS</span>
                      <div className={`dlp-row-p ${!p1 ? 'open' : ''} ${g.result?.winner === 1 ? 'won' : ''}`}>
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

                    <div className="dlp-row-right">
                      <div className="dl-card-prize">
                        <span className="dl-prize-lbl">WIN POT</span>
                        <div className="dl-prize-val gold">
                          <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
                          <strong>{formatGems(g.payout)}</strong>
                        </div>
                        <span className="dl-prize-buyin">Stake {formatGems(g.bet)}</span>
                      </div>
                      <div className="dl-row-actions">
                        {g.status === 'waiting' && isMine && (
                          <button
                            type="button"
                            className="bevel-gold dl-row-btn"
                            disabled={busy}
                            onClick={() => void callBot(g.game_id)}
                          >
                            ⚡ CALL BOT
                          </button>
                        )}
                        {g.status === 'waiting' && !isMine && (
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

  const isCreator = game?.you === 0;
  const p0 = game?.players?.[0];

  async function callBot() {
    setBusy(true);
    dlSfx.click();
    try {
      await apiFetch(`/api/dl-pvp/${kind}/bot`, {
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

  async function cancelGame() {
    setBusy(true);
    dlSfx.click();
    try {
      const d = await apiFetch(`/api/dl-pvp/${kind}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id }),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      toast('Match cancelled and stake refunded.', 'success');
      navigate(routeBase);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dlp-wait-card">
      <div className="dlp-wait-badge">WAITING FOR OPPONENT</div>
      <h2>{title} · #{String(game.game_id).slice(-5).toUpperCase()}</h2>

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

      <div className="dlp-wait-pot">
        <span>WINNER TAKES</span>
        <img src="/assets/icons/coin.png" width={18} height={18} alt="" />
        <strong className="gold">{formatGems(game.payout)} GEMS</strong>
      </div>

      <div className="dlp-wait-actions">
        {isCreator ? (
          <>
            <button type="button" className="bevel-gold dlp-wait-btn" disabled={busy} onClick={() => void callBot()}>
              ⚡ CALL BOT TO START
            </button>
            <button
              type="button"
              className="bevel-purple dlp-wait-btn"
              onClick={() => {
                navigator.clipboard?.writeText(window.location.href).catch(() => {});
                toast('Invite link copied!', 'success');
              }}
            >
              COPY INVITE LINK
            </button>
            <button type="button" className="bevel dlp-wait-btn" disabled={busy} onClick={() => void cancelGame()}>
              CANCEL &amp; REFUND
            </button>
          </>
        ) : (
          <button type="button" className="bevel-gold dlp-wait-btn" disabled={busy} onClick={() => void joinGame()}>
            JOIN MATCH ({formatGems(game.bet)} GEMS)
          </button>
        )}
      </div>
    </div>
  );
};
