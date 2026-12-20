import React, { useState, useEffect, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents, xpToLevel, levelToXp } from '../utils/format';
import { playSound } from '../utils/sound';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import { HugoSwitch } from '../components/HugoPrimitives';
import './SecondaryPages.css';

const LEVEL_TIERS_INFO = [
  { label: 'Lv 1', sampleLv: 1, req: '0 XP', name: 'Rookie' },
  { label: 'Lv 2–25', sampleLv: 10, req: '1K – 2.8M XP', name: 'Emerald' },
  { label: 'Lv 26–50', sampleLv: 35, req: '3.1M – 16.8M XP', name: 'Sapphire' },
  { label: 'Lv 51–75', sampleLv: 60, req: '17.6M – 47.1M XP', name: 'Amethyst' },
  { label: 'Lv 76–99', sampleLv: 85, req: '48.7M – 95M XP', name: 'Gem Master' },
  { label: 'Lv 100', sampleLv: 100, req: '100M XP', name: 'Gold Fire' },
];

export const ProfilePage: React.FC = () => {
  const { pathname } = useLocation();
  const {
    user,
    apiFetch,
    toast,
    refreshUser,
    setBalanceLocal,
    setAuthModalOpen,
    sfxVolume,
    sfxMuted,
    setSfxVolume,
    toggleSfxMute,
  } = useApp();

  const tab = pathname.includes('/history')
    ? 'history'
    : pathname.includes('/settings')
    ? 'settings'
    : 'transactions';

  const [txs, setTxs] = useState<any[]>([]);
  const [bets, setBets] = useState<any[]>([]);
  const [mcUsername, setMcUsername] = useState(user?.mcUsername || '');
  const [anonBusy, setAnonBusy] = useState(false);
  const [chatMentions, setChatMentions] = useState<boolean>(() => localStorage.getItem('hr_mentions') !== '0');
  const [discordInput, setDiscordInput] = useState('');

  const loadData = useCallback(() => {
    if (!user) return;
    apiFetch('/api/profile/transactions').then((d) => setTxs(d.transactions || [])).catch(() => {});
    apiFetch('/api/profile/history').then((d) => setBets(d.bets || [])).catch(() => {});
  }, [user, apiFetch]);

  useEffect(() => {
    if (!user) return;
    setMcUsername(user.mcUsername || user.username);
    loadData();
  }, [user, loadData]);

  async function toggleAnonMode() {
    if (!user || anonBusy) return;
    const next = !user.anon;
    setAnonBusy(true);
    try {
      await apiFetch('/api/user/anon', {
        method: 'POST',
        body: JSON.stringify({ enable: next }),
      });
      await refreshUser();
      playSound('click', 0.45);
      toast(
        next
          ? 'Anonymous Mode ENABLED — your username & avatar are now hidden everywhere!'
          : 'Anonymous Mode DISABLED — your username is now visible again.',
        next ? 'success' : 'info'
      );
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setAnonBusy(false);
    }
  }

  function toggleChatMentions() {
    const next = !chatMentions;
    setChatMentions(next);
    localStorage.setItem('hr_mentions', next ? '1' : '0');
    playSound('click', 0.35);
    toast(next ? 'Chat mentions enabled.' : 'Chat mentions muted.', 'info');
  }

  async function saveMcUsername() {
    try {
      await apiFetch('/api/profile/settings', {
        method: 'POST',
        body: JSON.stringify({ soundVolume: sfxVolume / 100, mcUsername }),
      });
      await refreshUser();
      playSound('click', 0.4);
      toast('Minecraft username saved!', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function cancelWithdrawal(id: string) {
    try {
      const d = await apiFetch(`/api/trading/mc/cancel/${id}`, { method: 'POST' });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      playSound('deposit', 0.5);
      toast('Withdrawal cancelled & Gems refunded!', 'success');
      loadData();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function linkDiscord() {
    if (!discordInput.trim()) return toast('Enter your Discord username (e.g. player#0001).', 'error');
    try {
      await apiFetch('/api/discord/link', {
        method: 'POST',
        body: JSON.stringify({ username: discordInput.trim() }),
      });
      setDiscordInput('');
      await refreshUser();
      playSound('win', 0.5);
      toast('Discord account linked!', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function unlinkDiscord() {
    try {
      await apiFetch('/api/discord', { method: 'DELETE' });
      await refreshUser();
      toast('Discord account unlinked.', 'info');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function revokeDevice(id: string) {
    try {
      await apiFetch(`/api/user/sessions/${id}`, { method: 'DELETE' });
      await refreshUser();
      toast('Session revoked.', 'info');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function revokeAllOtherDevices() {
    try {
      await apiFetch('/api/user/sessions/revoke-all', { method: 'POST' });
      await refreshUser();
      toast('Signed out of all other devices.', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  if (!user) {
    return (
      <div style={{ maxWidth: 640, margin: '60px auto', padding: 30, borderRadius: 12, background: '#262147', textAlign: 'center' }}>
        <h2>PROFILE</h2>
        <p style={{ color: '#ADA3EF', margin: '12px 0 18px' }}>Sign in to view your Minecraft transactions, level progress, bet history, and settings.</p>
        <button className="bevel-gold" style={{ height: 40, padding: '0 24px' }} onClick={() => setAuthModalOpen(true)}>
          SIGN IN
        </button>
      </div>
    );
  }

  // Exact 1:1 HugoGambling XP & Level progression (1 Gem wagered = 1 XP, 100 levels)
  const xp = Math.max(0, Math.floor(user.xp || 0));
  const lv = xpToLevel(xp);
  const currXp = levelToXp(lv);
  const nextXp = lv >= 100 ? levelToXp(100) : levelToXp(lv + 1);
  const earnedInLevel = Math.max(0, xp - currXp);
  const neededForLevel = Math.max(1, nextXp - currXp);
  const xpPct = lv >= 100 ? 100 : Math.max(0, Math.min(100, (earnedInLevel / neededForLevel) * 100));
  const vipBoostPct = ((lv - 1) * 0.5).toFixed(1);
  const totalProfit = Math.floor((user.withdrawn || 0) - (user.deposited || 0));

  return (
    <div className="pf-page fadein">
      {/* 1:1 HugoGambling Profile Top Header */}
      <div className="pf-top-header">
        <div className="pf-top-title">
          <img src="/assets/icons/user.svg" width={18} height={18} alt="" />
          <span>PROFILE</span>
          {user.anon && (
            <span className="pf-anon-pill">
              <img src="/assets/icons/anon.svg" height={12} alt="" />
              ANONYMOUS ACTIVE
            </span>
          )}
        </div>
        <div className="pf-account-id">
          Account ID: <span>{user.id}</span>
        </div>
      </div>

      {/* 1:1 HugoGambling Profile Identity + 4 Stat Cards + Live XP Bar */}
      <div className="pf-hero-card">
        <div className="pf-user-row">
          <div className="pf-identity">
            <Avatar username={user.username} xp={xp} size={64} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
                <h1 className="pf-username">{user.username}</h1>
                <LevelBadge level={lv} />
                {user.role !== 'USER' && <span className="gold bold" style={{ fontSize: 12 }}>{user.role}</span>}
                <span className="pf-vip-pill">VIP +{vipBoostPct}% RAKEBACK</span>
              </div>
              <p className="pf-sub-meta">
                Linked Minecraft Name: <strong className="white">{user.mcUsername}</strong>
                {user.discord && (
                  <>
                    {' '}· Discord: <strong style={{ color: '#8F9BFF' }}>{user.discord.username}</strong>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="pf-stats-grid">
            <div className="pf-stat-card">
              <div className="pf-stat-val">
                <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
                <span>
                  {formatGems(user.wagered)}
                  <span className="gray">{formatCents(user.wagered)}</span>
                </span>
              </div>
              <span className="pf-stat-lbl">WAGERED</span>
            </div>
            <div className="pf-stat-card">
              <div className="pf-stat-val">
                <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
                <span>
                  {formatGems(user.withdrawn)}
                  <span className="gray">{formatCents(user.withdrawn)}</span>
                </span>
              </div>
              <span className="pf-stat-lbl">WITHDRAWN</span>
            </div>
            <div className="pf-stat-card">
              <div className="pf-stat-val">
                <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
                <span>
                  {formatGems(user.deposited)}
                  <span className="gray">{formatCents(user.deposited)}</span>
                </span>
              </div>
              <span className="pf-stat-lbl">DEPOSITED</span>
            </div>
            <div className="pf-stat-card profit">
              <div className="pf-stat-val">
                <img src="/assets/icons/coin.png" width={15} height={15} alt="" />
                <span className={totalProfit >= 0 ? 'green' : ''}>
                  {totalProfit < 0 ? '-' : ''}
                  {formatGems(Math.abs(totalProfit))}
                  <span className="gray">{formatCents(Math.abs(totalProfit))}</span>
                </span>
              </div>
              <span className="pf-stat-lbl">TOTAL PROFIT</span>
            </div>
          </div>
        </div>

        {/* 1:1 HugoGambling Level Progress Bar (profile.js:67-75) */}
        <div className="pf-level-container">
          <LevelBadge level={lv} />
          <div className="pf-xp-track">
            <div className="pf-xp-fill" style={{ width: `${xpPct.toFixed(2)}%` }} />
            <div className="pf-xp-label">
              {lv >= 100
                ? `MAX LEVEL 100 · ${xp.toLocaleString()} XP`
                : `${earnedInLevel.toLocaleString()} / ${neededForLevel.toLocaleString()} XP`}
            </div>
          </div>
          <LevelBadge level={Math.min(100, lv + 1)} />
        </div>

        <div className="pf-level-footer">
          <p className="pf-level-hint">
            <strong className="gold">1 Gem Wagered = 1 XP</strong> · Level <strong>{lv}</strong> / 100
            {lv < 100 && (
              <>
                {' '}· <strong>{(nextXp - xp).toLocaleString()} XP</strong> to Level {lv + 1}
              </>
            )}
          </p>
          <div className="pf-tiers-row">
            {LEVEL_TIERS_INFO.map((t) => {
              const active =
                (t.sampleLv === 1 && lv === 1) ||
                (t.sampleLv === 10 && lv >= 2 && lv <= 25) ||
                (t.sampleLv === 35 && lv >= 26 && lv <= 50) ||
                (t.sampleLv === 60 && lv >= 51 && lv <= 75) ||
                (t.sampleLv === 85 && lv >= 76 && lv <= 99) ||
                (t.sampleLv === 100 && lv >= 100);
              return (
                <div key={t.label} className={`pf-tier-chip ${active ? 'active' : ''}`} title={`${t.name}: ${t.req}`}>
                  <LevelBadge level={t.sampleLv} />
                  <span>{t.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Link to="/profile/transactions" className={tab === 'transactions' ? 'bevel-gold' : 'bevel'} style={{ height: 36, padding: '0 18px', display: 'flex', alignItems: 'center', fontSize: 13, fontWeight: 700 }}>
          TRANSACTIONS
        </Link>
        <Link to="/profile/history" className={tab === 'history' ? 'bevel-gold' : 'bevel'} style={{ height: 36, padding: '0 18px', display: 'flex', alignItems: 'center', fontSize: 13, fontWeight: 700 }}>
          GAME HISTORY
        </Link>
        <Link to="/profile/settings" className={tab === 'settings' ? 'bevel-gold' : 'bevel'} style={{ height: 36, padding: '0 18px', display: 'flex', alignItems: 'center', fontSize: 13, fontWeight: 700 }}>
          SETTINGS
        </Link>
      </div>

      {/* Tab 1: Minecraft Transactions */}
      {tab === 'transactions' && (
        <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid #3A336D' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '100px 150px 1fr 130px 160px', padding: '12px 18px', background: '#262147', fontSize: 12, fontWeight: 700, color: '#ADA3EF' }}>
            <span>TYPE</span>
            <span>SERVER / METHOD</span>
            <span>MINECRAFT ACCOUNT</span>
            <span style={{ textAlign: 'right' }}>GEMS</span>
            <span style={{ textAlign: 'right' }}>STATUS / ACTION</span>
          </div>
          {txs.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: '#837EC1', background: 'rgba(30,26,58,0.6)' }}>No Minecraft transactions yet.</div>
          ) : (
            txs.map((t, i) => (
              <div
                key={t.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '100px 150px 1fr 130px 160px',
                  padding: '12px 18px',
                  alignItems: 'center',
                  background: i % 2 === 0 ? 'rgba(90,84,153,0.28)' : 'rgba(90,84,153,0.14)',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                <span className={t.type === 'deposit' || t.type === 'promo' ? 'green' : 'gold'} style={{ textTransform: 'uppercase' }}>
                  {t.type}
                </span>
                <span>{t.method}</span>
                <span style={{ color: '#ADA3EF' }}>{t.mcUsername || user.mcUsername}</span>
                <span style={{ textAlign: 'right' }}>{formatGems(t.gems)}</span>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
                  <span
                    style={{
                      color:
                        t.status === 'completed'
                          ? '#59E878'
                          : t.status === 'declined' || t.status === 'cancelled'
                          ? '#FF5141'
                          : '#FCA31E',
                      textTransform: 'uppercase',
                      fontSize: 12,
                    }}
                  >
                    {t.status}
                  </span>
                  {t.type === 'withdraw' && t.status === 'pending' && (
                    <button
                      onClick={() => cancelWithdrawal(t.id)}
                      style={{
                        height: 24,
                        padding: '0 8px',
                        borderRadius: 3,
                        border: 'none',
                        background: '#E2564D',
                        color: '#fff',
                        fontSize: 10,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      CANCEL
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 2: Bet History */}
      {tab === 'history' && (
        <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid #3A336D' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr 140px 110px 140px', padding: '12px 18px', background: '#262147', fontSize: 12, fontWeight: 700, color: '#ADA3EF' }}>
            <span>GAME</span>
            <span>TIME</span>
            <span style={{ textAlign: 'right' }}>WAGER</span>
            <span style={{ textAlign: 'right' }}>MULTI</span>
            <span style={{ textAlign: 'right' }}>PAYOUT</span>
          </div>
          {bets.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: '#837EC1', background: 'rgba(30,26,58,0.6)' }}>No bets recorded yet.</div>
          ) : (
            bets.map((b, i) => (
              <div
                key={b.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '140px 1fr 140px 110px 140px',
                  padding: '12px 18px',
                  background: i % 2 === 0 ? 'rgba(90,84,153,0.28)' : 'rgba(90,84,153,0.14)',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                <span style={{ textTransform: 'uppercase' }}>{b.game}</span>
                <span style={{ color: '#ADA3EF' }}>{new Date(b.createdAt).toLocaleString()}</span>
                <span style={{ textAlign: 'right' }}>{formatGems(b.wager)}</span>
                <span style={{ textAlign: 'right', color: b.multiplier >= 1 ? '#59E878' : '#8A82C0' }}>{b.multiplier}x</span>
                <span style={{ textAlign: 'right', color: b.payout > 0 ? '#59E878' : '#8A82C0' }}>{formatGems(b.payout)}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 3: 1:1 HugoGambling Settings Table + Discord & Active Devices */}
      {tab === 'settings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* 1:1 HugoGambling SETTING | ACTION Table (user_settings.js:18-66) */}
          <div className="pf-settings-table">
            <div className="pf-settings-head">
              <span>SETTING</span>
              <span>ACTION</span>
            </div>

            {/* Row 1: Anonymous Mode (Default OFF, instant toggle) */}
            <div className="pf-settings-row odd">
              <div className="pf-settings-info">
                <div className="pf-settings-title">
                  <img src="/assets/icons/anon.svg" height={15} alt="" />
                  <span>ANONYMOUS MODE</span>
                  <span className={`pf-status-badge ${user.anon ? 'on' : 'off'}`}>
                    {user.anon ? 'ON — HIDDEN' : 'OFF'}
                  </span>
                </div>
                <p className="pf-settings-desc">
                  Hides your Minecraft username &amp; avatar across Live Bets, Chat, Games, Coinflip, Case Battles, Leaderboard, Rain &amp; Profile Inspect.
                </p>
              </div>
              <div className="pf-settings-action">
                <HugoSwitch
                  active={Boolean(user.anon)}
                  onChange={toggleAnonMode}
                  disabled={anonBusy}
                  green
                  ariaLabel="Toggle Anonymous Mode"
                />
              </div>
            </div>

            {/* Row 2: Sound Volume */}
            <div className="pf-settings-row even">
              <div className="pf-settings-info">
                <div className="pf-settings-title">
                  <span>SOUND</span>
                  <span className="gold" style={{ fontSize: 12 }}>{sfxMuted ? 'MUTED' : `${sfxVolume}%`}</span>
                </div>
                <p className="pf-settings-desc">Adjust master game &amp; UI sound effect volume.</p>
              </div>
              <div className="pf-settings-action pf-sound-controls">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={sfxMuted ? 0 : sfxVolume}
                  onChange={(e) => setSfxVolume(Number(e.target.value))}
                  style={{ width: 170, accentColor: '#FCA31E' }}
                />
                <button type="button" className={sfxMuted ? 'bevel-gold' : 'bevel'} style={{ height: 30, padding: '0 12px', fontSize: 11 }} onClick={toggleSfxMute}>
                  {sfxMuted ? 'UNMUTE' : 'MUTE'}
                </button>
                <button type="button" className="bevel-light" style={{ height: 30, padding: '0 12px', fontSize: 11 }} onClick={() => playSound('win', 0.6)}>
                  TEST
                </button>
              </div>
            </div>

            {/* Row 3: Chat Mentions */}
            <div className="pf-settings-row odd">
              <div className="pf-settings-info">
                <div className="pf-settings-title">
                  <span>CHAT MENTIONS</span>
                </div>
                <p className="pf-settings-desc">Highlight and play a ping when another player mentions you in chat.</p>
              </div>
              <div className="pf-settings-action">
                <HugoSwitch
                  active={chatMentions}
                  onChange={toggleChatMentions}
                  green
                  ariaLabel="Toggle Chat Mentions"
                />
              </div>
            </div>

            {/* Row 4: Linked Minecraft Username */}
            <div className="pf-settings-row even">
              <div className="pf-settings-info">
                <div className="pf-settings-title">
                  <span>LINKED MINECRAFT USERNAME</span>
                </div>
                <p className="pf-settings-desc">Used for HugoSMP in-game /pay deposits and Gem withdrawals.</p>
              </div>
              <div className="pf-settings-action" style={{ display: 'flex', gap: 8 }}>
                <input
                  value={mcUsername}
                  onChange={(e) => setMcUsername(e.target.value)}
                  style={{
                    width: 190,
                    height: 36,
                    borderRadius: 4,
                    border: '1px solid #423B78',
                    background: '#1D183C',
                    color: '#fff',
                    padding: '0 12px',
                    fontFamily: 'Geogrotesque Wide, sans-serif',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                />
                <button type="button" className="bevel-gold" style={{ height: 36, padding: '0 16px', fontSize: 12 }} onClick={saveMcUsername}>
                  SAVE
                </button>
              </div>
            </div>
          </div>

          {/* Discord Link & Active Sessions */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 18 }}>
            {/* Discord Linking */}
            <div style={{ borderRadius: 10, background: '#262147', border: '1px solid #3E3771', padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ width: 28, height: 28, borderRadius: 6, background: '#5865F2', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 13 }}>
                  D
                </span>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>DISCORD ACCOUNT</h2>
                  <p style={{ fontSize: 11, color: '#ADA3EF' }}>Link Discord for giveaways, Rain alerts &amp; SMP support</p>
                </div>
              </div>

              {user.discord ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderRadius: 6, background: 'rgba(88,101,242,0.16)', border: '1px solid rgba(88,101,242,0.45)' }}>
                  <div>
                    <p style={{ fontWeight: 800, fontSize: 14, color: '#fff' }}>{user.discord.username}</p>
                    <p style={{ fontSize: 11, color: '#ADA3EF' }}>
                      Linked {new Date(user.discord.linkedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    onClick={unlinkDiscord}
                    style={{ height: 30, padding: '0 12px', borderRadius: 4, border: 'none', background: '#E2564D', color: '#fff', fontWeight: 800, fontSize: 11, cursor: 'pointer' }}
                  >
                    UNLINK
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    value={discordInput}
                    onChange={(e) => setDiscordInput(e.target.value)}
                    placeholder="Discord handle (e.g. hugo_mc)"
                    style={{ flex: 1, height: 38, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontFamily: 'Geogrotesque Wide, sans-serif', fontWeight: 700, fontSize: 13 }}
                  />
                  <button className="bevel-purple" style={{ height: 38, padding: '0 16px', fontSize: 12 }} onClick={linkDiscord}>
                    LINK DISCORD
                  </button>
                </div>
              )}
            </div>

            {/* Active Devices / Sessions */}
            <div style={{ borderRadius: 10, background: '#262147', border: '1px solid #3E3771', padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>ACTIVE DEVICES &amp; SESSIONS</h2>
                {(user.devices || []).length > 1 && (
                  <button className="bevel-light" style={{ height: 28, padding: '0 10px', fontSize: 11 }} onClick={revokeAllOtherDevices}>
                    SIGN OUT OTHERS
                  </button>
                )}
              </div>

              {(user.devices || []).length === 0 ? (
                <p style={{ fontSize: 12, color: '#8A82C0' }}>Current browser session active.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(user.devices || []).map((dev: any) => (
                    <div
                      key={dev.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 6,
                        background: '#1D183C',
                        border: '1px solid #352E64',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {dev.name || 'Browser Session'}
                          </span>
                          {dev.current && (
                            <span style={{ fontSize: 9, fontWeight: 800, padding: '2px 6px', borderRadius: 3, background: 'rgba(89,232,120,0.18)', color: '#59E878' }}>
                              CURRENT
                            </span>
                          )}
                        </div>
                        <p style={{ fontSize: 11, color: '#8A82C0', marginTop: 2 }}>
                          IP: {dev.ip || '127.0.0.1'} · {dev.signedInAt ? new Date(dev.signedInAt).toLocaleString() : 'Active'}
                        </p>
                      </div>
                      {!dev.current && (
                        <button
                          onClick={() => revokeDevice(dev.id)}
                          style={{ height: 26, padding: '0 10px', borderRadius: 4, border: 'none', background: '#E2564D', color: '#fff', fontWeight: 800, fontSize: 10, cursor: 'pointer' }}
                        >
                          REVOKE
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
