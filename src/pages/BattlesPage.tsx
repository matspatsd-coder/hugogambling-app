import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents } from '../utils/format';
import { playSound } from '../utils/sound';
import { Avatar } from '../components/Avatar';
import { HugoToggle, HugoSwitch, RoundCount, ActiveGameLoader } from '../components/HugoPrimitives';
import './CoinflipPage.css';
import './Battles.css';

type FilterMode = 'all' | 'joinable' | 'ended';

export const BattlesPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();
  const [battles, setBattles] = useState<any[]>([]);
  const [cases, setCases] = useState<any[]>([]);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [sortByPrice, setSortByPrice] = useState<boolean>(true);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch('/api/battles')
      .then((d) => setBattles(d.battles || []))
      .catch(() => {});
    apiFetch('/api/cases')
      .then((d) => setCases(d.cases || []))
      .catch(() => {});
    return subscribeWs('battle:update', (p) => {
      if (!p.battle || p.lobbyHidden) return;
      setBattles((prev) => {
        const exists = prev.some((b) => b.id === p.battle.id);
        return exists ? prev.map((b) => (b.id === p.battle.id ? p.battle : b)) : [p.battle, ...prev];
      });
    });
  }, [apiFetch, subscribeWs]);

  const caseMap = useMemo(() => new Map(cases.map((c) => [c.slug, c])), [cases]);

  const joinableCount = battles.filter((b) => b.status === 'waiting').length;
  const totalBattleValue = battles
    .filter((b) => b.status !== 'ended')
    .reduce((s, b) => s + Number(b.joinCost ?? b.totalCost ?? 0), 0);

  const filtered = battles.filter((b) => {
    if (filterMode === 'joinable') return b.status === 'waiting';
    if (filterMode === 'ended') return b.status === 'ended';
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (a.status !== 'ended' && b.status === 'ended') return -1;
    if (a.status === 'ended' && b.status !== 'ended') return 1;
    if (sortByPrice) return Number(b.joinCost ?? b.totalCost ?? 0) - Number(a.joinCost ?? a.totalCost ?? 0);
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  async function handleLobbyJoin(b: any) {
    if (!user) return setAuthModalOpen(true);
    if (joiningId) return;
    const openSeat = b.seats?.find((s: any) => !s.user);
    if (!openSeat) return navigate(`/battle/${b.id}`);
    setJoiningId(b.id);
    playSound('click', 0.5);
    try {
      const d = await apiFetch(`/api/battles/${b.id}/join`, {
        method: 'POST',
        body: JSON.stringify({ slot: openSeat.slot }),
      });
      if (d.balance !== undefined) setBalanceLocal(d.balance);
      navigate(`/battle/${b.id}`);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setJoiningId(null);
    }
  }

  return (
    <div className="bt-page fadein">
      {/* 1:1 Battles Header Bar (battles_lobby.js) */}
      <div className="cf-header">
        <div className="cf-header-section">
          <p className="cf-title">
            <img src="/assets/icons/battles.svg" height={18} alt="" />
            BATTLES
          </p>

          <div className="cost cf-pool-cost">
            <img src="/assets/icons/coin.png" height={15} alt="" />
            <p>
              {formatGems(totalBattleValue)}
              <span className="gray">{formatCents(totalBattleValue)}</span>
            </p>
          </div>

          {(['all', 'joinable', 'ended'] as FilterMode[]).map((mode) => (
            <div
              key={mode}
              className="bt-filter-toggle"
              onClick={() => {
                setFilterMode(mode);
                playSound('click', 0.3);
              }}
            >
              <span>{mode.toUpperCase()}</span>
              <HugoToggle
                active={filterMode === mode}
                onChange={() => {
                  setFilterMode(mode);
                  playSound('click', 0.3);
                }}
                ariaLabel={`Filter ${mode}`}
              />
            </div>
          ))}
        </div>

        <div className="cf-header-section right">
          <div className="bt-sort-wrap">
            <span
              className={!sortByPrice ? 'active' : ''}
              onClick={() => {
                setSortByPrice(false);
                playSound('click', 0.3);
              }}
            >
              <span className="bt-sort-trim">SORT BY </span>DATE
            </span>
            <HugoSwitch
              active={sortByPrice}
              onChange={() => {
                setSortByPrice((v) => !v);
                playSound('click', 0.3);
              }}
              ariaLabel="Toggle sort by date or price"
            />
            <span
              className={sortByPrice ? 'active' : ''}
              onClick={() => {
                setSortByPrice(true);
                playSound('click', 0.3);
              }}
            >
              <span className="bt-sort-trim">SORT BY </span>PRICE
            </span>
          </div>

          <p className="cf-stat">
            {battles.length} <span className="green">GAMES</span>
          </p>
          <p className="cf-stat">
            {joinableCount} <span className="green">JOINABLE</span>
          </p>

          <button
            type="button"
            className="bevel-gold cf-create-btn"
            onClick={() => {
              playSound('click', 0.45);
              user ? navigate('/battle/create') : setAuthModalOpen(true);
            }}
          >
            CREATE NEW
          </button>
        </div>
      </div>

      <div className="cf-divider" />

      {/* 1:1 Battles Lobby Rows (battles_lobby.js lt) */}
      <div className="bt-list">
        {sorted.length === 0 ? (
          <div className="cf-empty">No case battles in this filter. Click CREATE NEW to launch a Minecraft battle!</div>
        ) : (
          sorted.map((b) => {
            const isGroup = b.gamemode === 'group';
            const hasJoined = Boolean(user && b.seats?.some((s: any) => s.user?.id === user.id));
            const modeLabel = isGroup ? 'Group' : b.mode || '1v1';

            return (
              <div key={b.id} className="bt-preview-row">
                {/* Floating Top-Left Mode Tab */}
                <div className={`bt-mode-tab ${isGroup ? 'group' : ''}`}>
                  {isGroup && <img src="/assets/icons/hands.svg" height={14} alt="" />}
                  <span>{modeLabel}</span>
                </div>

                {/* Floating Top-Left Crazy Tab */}
                {b.crazy && (
                  <div className="bt-crazy-tab">
                    <img src="/assets/icons/crazy.svg" height={14} alt="" />
                    <span>CRAZY</span>
                  </div>
                )}

                {/* Floating Top-Right Skewed Neon-Emerald Funding Badge */}
                {b.funding > 0 && (
                  <div className="bt-funding-tab">
                    <span>-{b.funding}%</span>
                  </div>
                )}

                {/* Left: Exact RoundCount Badge + Team Avatars & VS Icons */}
                <div className="bt-left">
                  <RoundCount total={b.cases.length} active={b.status === 'live'} />

                  <div className="bt-teams">
                    {b.seats.map((s: any, idx: number) => {
                      const isLost = b.status === 'ended' && !isGroup && b.winnerTeam !== s.team;
                      const teamTier =
                        !isGroup && b.mode === '2v2'
                          ? s.team === 0
                            ? 'blueteam'
                            : 'yellowteam'
                          : 'purple';
                      const nextSeat = b.seats[idx + 1];
                      const showVs = Boolean(nextSeat && s.team !== nextSeat.team);
                      const showHands = Boolean(nextSeat && isGroup);

                      return (
                        <React.Fragment key={s.slot}>
                          <div className={`bt-seat-wrap ${isLost ? 'lum' : ''}`}>
                            <Avatar
                              username={s.user ? s.user.username : '?'}
                              xp={s.user?.xp || 0}
                              size={42}
                              borderTier={s.user ? teamTier : 'dark'}
                            />
                          </div>
                          {showHands && (
                            <img src="/assets/icons/goldhands.svg" height={18} width={18} alt="group" />
                          )}
                          {showVs && (
                            <img src="/assets/icons/battles.svg" height={16} width={16} alt="vs" />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>

                {/* Center: Dark Scrollable Case Strip */}
                <div className="bt-cases-strip">
                  {b.cases.map((slug: string, idx: number) => {
                    const c = caseMap.get(slug);
                    return (
                      <img
                        key={idx}
                        src={c?.img || '/assets/cases-media/public/cases/farm-case.png'}
                        alt={c?.name || slug}
                        height={74}
                        style={{ objectFit: 'contain', flexShrink: 0 }}
                      />
                    );
                  })}
                </div>

                {/* Right: Cost + Live Loader / Direct Join + Eye View Button */}
                <div className="bt-right">
                  <div className="cost" style={{ height: 30, padding: '0 10px' }}>
                    <img src="/assets/icons/coin.png" height={15} alt="" />
                    <p>
                      {formatGems(b.joinCost ?? b.totalCost)}
                      <span className="gray">{formatCents(b.joinCost ?? b.totalCost)}</span>
                    </p>
                  </div>

                  <div className="bt-controls">
                    {b.status === 'live' && <ActiveGameLoader />}

                    {b.status === 'waiting' && !hasJoined && (
                      <button
                        type="button"
                        className="bevel-gold bt-join-btn"
                        disabled={joiningId === b.id}
                        onClick={() => handleLobbyJoin(b)}
                      >
                        JOIN
                      </button>
                    )}

                    <Link to={`/battle/${b.id}`} className="bevel-light cf-view-btn" title="Watch Battle">
                      <svg xmlns="http://www.w3.org/2000/svg" width="13" height="8" viewBox="0 0 13 8" fill="#ADA3EF">
                        <path d="M6.5 0C4.01621 0 1.76378 1.3589 0.101718 3.56612C-0.0339061 3.74696 -0.0339061 3.99959 0.101718 4.18042C1.76378 6.3903 4.01621 7.74921 6.5 7.74921C8.98379 7.74921 11.2362 6.3903 12.8983 4.18308C13.0339 4.00225 13.0339 3.74962 12.8983 3.56878C11.2362 1.3589 8.98379 0 6.5 0ZM6.67817 6.60305C5.02941 6.70676 3.66784 5.34786 3.77156 3.69643C3.85665 2.33487 4.96026 1.23126 6.32183 1.14616C7.97059 1.04245 9.33216 2.40135 9.22844 4.05278C9.14069 5.41168 8.03708 6.51529 6.67817 6.60305ZM6.59573 5.34254C5.70752 5.39839 4.97356 4.66708 5.03206 3.77887C5.07727 3.0449 5.67295 2.45187 6.40692 2.404C7.29512 2.34816 8.02909 3.07947 7.97059 3.96768C7.92272 4.7043 7.32704 5.29733 6.59573 5.34254Z" />
                      </svg>
                    </Link>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
