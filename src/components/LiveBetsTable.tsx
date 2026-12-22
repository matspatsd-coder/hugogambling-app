import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents, formatTimeShort } from '../utils/format';
import { Avatar } from './Avatar';
import { LevelBadge } from './LevelBadge';
import './LiveBetsTable.css';

const GAME_ICON: Record<string, string> = {
  case: '/assets/icons/cases.svg',
  cases: '/assets/icons/cases.svg',
  battle: '/assets/icons/battles.svg',
  battles: '/assets/icons/battles.svg',
  mines: '/assets/icons/mines.svg',
  roulette: '/assets/icons/roulette.svg',
  coinflip: '/assets/icons/coinflip.svg',
  jackpot: '/assets/icons/jackpot.svg',
  crash: '/assets/icons/crash.svg',
  blackjack: '/assets/icons/blackjack.svg',
  towers: '/assets/icons/towers.svg',
  plinko: '/assets/icons/plinko.svg',
  duels: '/assets/icons/duels.svg',
  chicken: '/assets/icons/chicken.svg',
  upgrader: '/assets/icons/upgrader.svg',
  slider: '/assets/icons/slider.svg',
  rps: '/assets/icons/rps.svg',
  keno: '/assets/icons/keno.svg',
  pool: '/assets/icons/pool.svg',
  moles: '/assets/icons/moles.svg',
  slide: '/assets/icons/slide.svg',
  uno: '/assets/icons/uno.svg',
  'russian-roulette': '/assets/icons/russian-roulette.svg',
};

export const LiveBetsTable: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { recentBets, user, setInspectUsername } = useApp();
  const [tab, setTab] = useState<'all' | 'my' | 'high' | 'lucky'>('all');
  const [collapsed, setCollapsed] = useState(false);

  const maxRows = compact ? 6 : 10;
  const filtered = recentBets
    .filter((b) => {
      if (b.game === 'slots' || b.game === 'slot' || b.game === 'sports') return false;
      if (tab === 'my') return Boolean(user && b.userId === user.id);
      if (tab === 'high') return Number(b.wager || 0) >= 200_000;
      if (tab === 'lucky') return Number(b.multiplier || 0) >= 2.5;
      return true;
    })
    .slice(0, maxRows);

  return (
    <div className={`hr-bets-container ${compact ? 'compact' : ''} ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="hr-bets-options">
        {compact && (
          <div className="hr-bets-compact-label">
            <span className="hr-bets-live-dot" />
            <span>LIVE FEED</span>
          </div>
        )}
        <div className="hr-bets-tabs-group">
          {user && (
            <button
              type="button"
              className={`hr-bets-option ${tab === 'my' ? 'active' : ''}`}
              onClick={() => {
                setTab('my');
                if (collapsed) setCollapsed(false);
              }}
            >
              MY BETS
            </button>
          )}
          <button
            type="button"
            className={`hr-bets-option ${tab === 'all' ? 'active' : ''}`}
            onClick={() => {
              setTab('all');
              if (collapsed) setCollapsed(false);
            }}
          >
            ALL BETS
          </button>
          <button
            type="button"
            className={`hr-bets-option ${tab === 'high' ? 'active' : ''}`}
            onClick={() => {
              setTab('high');
              if (collapsed) setCollapsed(false);
            }}
          >
            HIGH BETS
          </button>
          <button
            type="button"
            className={`hr-bets-option ${tab === 'lucky' ? 'active' : ''}`}
            onClick={() => {
              setTab('lucky');
              if (collapsed) setCollapsed(false);
            }}
          >
            LUCKY WINS
          </button>
        </div>
        {compact && (
          <button
            type="button"
            className="hr-bets-collapse-btn"
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? 'SHOW FEED ▾' : 'HIDE ▴'}
          </button>
        )}
      </div>

      {!collapsed && (
      <table className="hr-bets-table" cellSpacing={0}>
        <thead className="hr-bets-header">
          <tr>
            <th>GAME</th>
            <th>USER</th>
            <th className="hr-bets-large">TIME</th>
            <th className="hr-bets-large">WAGER AMOUNT</th>
            <th className="hr-bets-large">MULTIPLIER</th>
            <th>PAYOUT</th>
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 ? (
            <tr>
              <td colSpan={6} className="hr-bets-empty">
                No bets in this category yet — jump into a game!
              </td>
            </tr>
          ) : (
            filtered.map((b) => {
              const wager = Number(b.wager || 0);
              const payout = Number(b.payout || 0);
              const mult = wager > 0 ? (typeof b.multiplier === 'number' ? b.multiplier : payout / wager) : null;
              const isProfit = mult !== null && mult > 1;
              return (
                <tr className="hr-bets-row" key={b.id}>
                  <td>
                    <div className="hr-bets-img-data white caps" title={b.game}>
                      <img src={GAME_ICON[b.game] || '/assets/icons/cube.svg'} alt="" height={17} />
                      <span className="hr-bets-game-name">{b.game}</span>
                    </div>
                  </td>
                  <td>
                    <div
                      className="hr-bets-img-data user"
                      style={{ cursor: b.anon || b.username === 'Anonymous' ? 'default' : 'pointer' }}
                      onClick={() => !b.anon && b.username && b.username !== 'Anonymous' && setInspectUsername(b.username)}
                    >
                      <Avatar username={b.username || 'Anonymous'} xp={b.xp || 0} anon={Boolean(b.anon)} size={30} />
                      <span className="hr-bets-username white">{b.username || 'Anonymous'}</span>
                      <LevelBadge xp={b.xp || 0} />
                    </div>
                  </td>
                  <td className="hr-bets-large">{formatTimeShort(b.createdAt)}</td>
                  <td className="hr-bets-large">
                    <div className="hr-bets-img-data white">
                      <img src="/assets/icons/coin.png" alt="" height={17} />
                      <p>
                        {formatGems(wager)}
                        <span className="hr-bets-cents">{formatCents(wager)}</span>
                      </p>
                    </div>
                  </td>
                  <td className={`hr-bets-large ${isProfit ? 'green' : ''}`}>
                    {mult === null ? '—' : `${Number(mult).toFixed(2)}x`}
                  </td>
                  <td>
                    <div className={`hr-bets-img-data ${isProfit ? 'gold' : 'lum'}`}>
                      <img src="/assets/icons/coin.png" alt="" height={17} />
                      <p>
                        {isProfit ? '+' : ''}
                        {formatGems(payout)}
                        <span className="hr-bets-cents">{formatCents(payout)}</span>
                      </p>
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      )}
    </div>
  );
};
