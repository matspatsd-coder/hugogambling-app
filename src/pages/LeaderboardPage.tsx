import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents, formatLongCountdown } from '../utils/format';
import { playSound } from '../utils/sound';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import './SecondaryPages.css';

type LeaderboardPeriod = 'daily' | 'weekly' | 'monthly' | 'alltime';

const PERIOD_TABS: { key: LeaderboardPeriod; label: string; descWord: string }[] = [
  { key: 'daily', label: 'DAILY', descWord: 'daily' },
  { key: 'weekly', label: 'WEEKLY', descWord: 'weekly' },
  { key: 'monthly', label: 'MONTHLY', descWord: 'monthly' },
  { key: 'alltime', label: 'ALL TIME', descWord: 'all-time' },
];

export const LeaderboardPage: React.FC = () => {
  const { apiFetch, setInspectUsername, recentBets, testModeExcludeLeaderboard } = useApp();
  const [period, setPeriod] = useState<LeaderboardPeriod>('daily');
  const [data, setData] = useState<any>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    apiFetch(`/api/leaderboard/${period}`).then(setData).catch(() => {});
  }, [period, apiFetch, recentBets.length]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const entries: any[] = data?.entries || [];
  const prizes: number[] = data?.prizes || [0, 0, 0];
  const leftMs = data?.endsAt ? Math.max(0, data.endsAt - now) : 0;
  const activeMeta = PERIOD_TABS.find((t) => t.key === period) || PERIOD_TABS[0];
  const guestsExcluded = data?.testModeExcludeLeaderboard ?? testModeExcludeLeaderboard;

  const handleInspect = (u: any) => {
    if (!u || u.anon || !u.username || u.username === 'Anonymous') return;
    setInspectUsername(u.username);
  };

  // Always render 3 stepped pedestals (1st | 2nd | 3rd -> CSS order places 2nd | 1st | 3rd)
  const podiumSlots = [1, 2, 3].map((place) => {
    const entry = entries[place - 1] || null;
    const reward = entry ? entry.reward : (prizes[place - 1] || 0);
    return { place, entry, reward };
  });

  return (
    <div className="lb-page">
      {/* 1:1 Golden Dashed Leaderboard Banner */}
      <div className="lb-banner">
        <img className="lb-art" src="/assets/art/goldswiggle.png" alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
        <img className="lb-art right" src="/assets/art/goldswiggle.png" alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />

        <img className="lb-coin c1" src="/assets/icons/coin.png" alt="" />
        <img className="lb-coin c2" src="/assets/icons/coin.png" alt="" />
        <img className="lb-coin c3" src="/assets/icons/coin.png" alt="" />
        <img className="lb-coin c4" src="/assets/icons/coin.png" alt="" />

        <div className="lb-periods">
          {PERIOD_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`bevel lb-period-btn ${period === tab.key ? 'active' : ''}`}
              onClick={() => {
                setPeriod(tab.key);
                playSound('click', 0.35);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <h1 className="lb-title">LEADERBOARD</h1>
        <p className="lb-desc">
          {period === 'alltime'
            ? 'All-time Hall of Fame — ranked purely by real player Minecraft Gems wagered on HugoGambling (zero bots).'
            : `Wager Minecraft Gems across every game mode to climb the ${activeMeta.descWord} rankings and claim massive Gem prizes!`}
        </p>
      </div>

      {/* Right-Aligned Countdown Timer (or Hall of Fame badge on All Time) */}
      <div className="lb-timer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        {guestsExcluded ? (
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              padding: '5px 12px',
              borderRadius: 6,
              background: 'rgba(252,163,30,0.14)',
              border: '1px solid rgba(252,163,30,0.42)',
              color: '#FCA31E',
              letterSpacing: '0.03em',
            }}
          >
            TEST PHASE · Guest 1B test bets are excluded from Leaderboard rankings
          </span>
        ) : (
          <span />
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {period === 'alltime' ? (
            <span className="lb-hof-pill">🏆 ALL-TIME HALL OF FAME · PLAYERS ONLY</span>
          ) : (
            <>
              <img src="/assets/icons/timer.svg" width={19} height={22} alt="" />
              <p>{formatLongCountdown(leftMs)}</p>
            </>
          )}
        </div>
      </div>

      {/* 1:1 Stepped Top-3 Podium (always 3 pedestals: 2nd | 1st | 3rd via CSS order) */}
      <div className="lb-podium-container">
        {podiumSlots.map(({ place, entry, reward }) => {
          const placeClass = place === 1 ? 'first' : place === 2 ? 'second' : 'third';
          const borderTier = place === 1 ? 'gold' : place === 2 ? 'silver' : 'bronze';
          const placeText = place === 1 ? '1st PLACE' : place === 2 ? '2nd PLACE' : '3rd PLACE';
          const isAnon = Boolean(entry?.anon || entry?.username === 'Anonymous');
          const clickable = Boolean(entry && !isAnon);

          return (
            <div
              key={place}
              className={`lb-podium ${placeClass} ${!entry ? 'empty' : ''} ${!clickable ? 'non-clickable' : ''}`}
              onClick={() => clickable && handleInspect(entry)}
            >
              <p className="lb-tag">{placeText}</p>
              <div style={{ marginTop: 10 }}>
                {entry ? (
                  <Avatar
                    username={entry.username}
                    xp={entry.xp}
                    anon={isAnon}
                    size={place === 1 ? 74 : 62}
                    borderTier={borderTier}
                  />
                ) : (
                  <div
                    className={`lb-empty-avatar ${borderTier}`}
                    style={{ width: place === 1 ? 74 : 62, height: place === 1 ? 74 : 62 }}
                  >
                    ?
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ opacity: entry ? 1 : 0.6 }}>{entry ? entry.username : 'No User'}</span>
                {entry && <LevelBadge xp={entry.xp} />}
              </div>
              <div className="cost lb-podium-cost">
                <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
                <p>
                  {formatGems(entry ? entry.wagered : 0)}
                  <span className="gray">{formatCents(entry ? entry.wagered : 0)}</span>
                </p>
              </div>
              <div className="lb-podium-bar" />
              <p className="lb-podium-prize">{period === 'alltime' ? 'HALL OF FAME' : 'PRIZE'}</p>
              {period === 'alltime' ? (
                <div className="lb-podium-hof">#{place} LEGEND</div>
              ) : (
                <div className="cost lb-podium-cost">
                  <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
                  <p className="gold">
                    {formatGems(reward)}
                    <span className="gray">{formatCents(reward)}</span>
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="lb-divider" />

      {/* 1:1 Leaderboard Table */}
      <div className="lb-table-header">
        <div className="lb-table-col" style={{ flex: '0.5 1 0' }}>
          <p>PLACE</p>
        </div>
        <div className="lb-table-col" style={{ flex: '1.6 1 0' }}>
          <p>USER</p>
        </div>
        <div className="lb-table-col">
          <p>WAGERED</p>
        </div>
        <div className="lb-table-col">
          <p>{period === 'alltime' ? 'RANK' : 'PRIZE'}</p>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="lb-empty-table">
          <img src="/assets/icons/leaderboard.svg" width={28} height={28} alt="" style={{ opacity: 0.65 }} />
          <div>
            <strong>No real player wagers recorded yet ({activeMeta.label})</strong>
            <p>Play any game mode to appear on the leaderboard — bots are permanently excluded.</p>
          </div>
        </div>
      ) : (
        entries.map((u) => {
          const isAnon = Boolean(u.anon || u.username === 'Anonymous');
          return (
            <div
              key={u.id}
              className={`lb-table-row ${isAnon ? 'non-clickable' : ''}`}
              onClick={() => !isAnon && handleInspect(u)}
            >
              <div className="lb-table-col" style={{ flex: '0.5 1 0' }}>
                <span className={u.place <= 3 ? 'gold' : 'white'}>#{u.place}</span>
              </div>
              <div className="lb-table-col" style={{ flex: '1.6 1 0' }}>
                <Avatar username={u.username} xp={u.xp} anon={isAnon} size={30} />
                <span className="white">{u.username}</span>
                <LevelBadge xp={u.xp} />
              </div>
              <div className="lb-table-col">
                <img src="/assets/icons/coin.png" height={15} alt="" />
                <span className="white">
                  {formatGems(u.wagered)}
                  <span className="gray">{formatCents(u.wagered)}</span>
                </span>
              </div>
              <div className="lb-table-col">
                {period === 'alltime' ? (
                  <span className="gold">TOP #{u.place}</span>
                ) : (
                  <>
                    <img src="/assets/icons/coin.png" height={15} alt="" />
                    <span className="gold">
                      {formatGems(u.reward)}
                      <span className="gray">{formatCents(u.reward)}</span>
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
};
