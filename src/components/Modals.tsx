import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents, mcBodyUrl, xpToLevel } from '../utils/format';
import { playSound } from '../utils/sound';
import { Avatar } from './Avatar';
import { LevelBadge } from './LevelBadge';
import { HugoEmblem3D, BrandWordmark } from './HugoBrand';
import './Modals.css';

export const Modals: React.FC = () => {
  const {
    user,
    testPhase,
    authModalOpen,
    setAuthModalOpen,
    rewardsModalOpen,
    setRewardsModalOpen,
    freeCoinsModalOpen,
    setFreeCoinsModalOpen,
    inspectUsername,
    setInspectUsername,
    apiFetch,
    toast,
    setBalanceLocal,
    refreshUser,
  } = useApp();

  /* --- Free Coins State (Owner only during Public Test Phase) --- */
  const [affInput, setAffInput] = useState('');
  const [promoInput, setPromoInput] = useState('');

  async function redeemCode(code: string) {
    if (!user) return setAuthModalOpen(true);
    if (!code.trim()) return;
    try {
      const d = await apiFetch('/api/deposit/redeem', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setBalanceLocal(d.balance);
      setAffInput('');
      setPromoInput('');
      toast(d.message || 'Code redeemed!', 'success');
      playSound('deposit', 0.65);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  /* --- 1:1 HugoGambling Rakeback State & Live Cooldown Ticker --- */
  const [rakebackData, setRakebackData] = useState<any>(null);
  const [rakebackNow, setRakebackNow] = useState<number>(Date.now());
  const [claimingTier, setClaimingTier] = useState<string | null>(null);

  useEffect(() => {
    if (!rewardsModalOpen || !user) return;
    let active = true;
    setRakebackNow(Date.now());
    apiFetch('/api/user/rakeback')
      .then((d) => {
        if (active) setRakebackData(d);
      })
      .catch(() => {});
    const timer = window.setInterval(() => setRakebackNow(Date.now()), 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [rewardsModalOpen, user, apiFetch]);

  function formatRakebackCountdown(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    if (d > 0) return `${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`;
    return `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
  }

  async function claimRakeback(tier: 'instant' | 'daily' | 'weekly' | 'monthly') {
    if (claimingTier) return;
    setClaimingTier(tier);
    try {
      const d = await apiFetch('/api/user/rakeback/claim', {
        method: 'POST',
        body: JSON.stringify({ type: tier, tier }),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      if (d.rakebackDetails) setRakebackData(d.rakebackDetails);
      refreshUser();
      toast(`Claimed ${formatGems(d.amount)} Gems from ${tier.toUpperCase()} rakeback!`, 'success');
      playSound('win', 0.65);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setClaimingTier(null);
    }
  }

  /* --- User Profile Inspect Modal --- */
  const [inspected, setInspected] = useState<any>(null);
  const [tipAmount, setTipAmount] = useState('');

  useEffect(() => {
    if (!inspectUsername) {
      setInspected(null);
      return;
    }
    apiFetch(`/api/users/${encodeURIComponent(inspectUsername)}`)
      .then((d) => setInspected(d.profile))
      .catch(() => setInspected(null));
  }, [inspectUsername, apiFetch]);

  async function sendTip() {
    if (!user) return setAuthModalOpen(true);
    if (!inspected) return;
    try {
      const d = await apiFetch('/api/users/tip', {
        method: 'POST',
        body: JSON.stringify({ username: inspected.username, amount: Number(tipAmount) }),
      });
      setBalanceLocal(d.balance);
      setTipAmount('');
      toast(`Tipped ${formatGems(Number(tipAmount))} Gems to ${inspected.username}!`, 'success');
      playSound('deposit', 0.6);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  const isOwner = user?.role === 'OWNER';

  return (
    <>
      {/* 1. Public Test Phase Notice Modal (replaces legacy demo / dev-code sign-in) */}
      {authModalOpen && (
        <div className="hr-modal-backdrop" onClick={() => setAuthModalOpen(false)}>
          <div className="hr-signin-container" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="hr-modal-close hr-signin-close"
              onClick={() => setAuthModalOpen(false)}
            >
              X
            </button>

            <div className="hr-signin-content">
              <h2>PUBLIC TEST PHASE</h2>
              <h1>
                WELCOME TO <span className="hr-signin-gold">HUGOGAMBLING</span>
              </h1>
              <div className="hr-signin-bar" />

              <div
                style={{
                  width: 396,
                  maxWidth: 'calc(100% - 32px)',
                  marginTop: 18,
                  padding: '22px 20px',
                  borderRadius: 10,
                  background: 'linear-gradient(180deg, rgba(252,163,30,0.12) 0%, rgba(40,36,74,0.85) 100%)',
                  border: '1px dashed rgba(252, 163, 30, 0.55)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 14,
                  textAlign: 'center',
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    padding: '4px 10px',
                    borderRadius: 4,
                    background: 'rgba(89, 232, 120, 0.16)',
                    color: '#59E878',
                  }}
                >
                  INSTANT ACCESS · NO LOGIN REQUIRED
                </span>

                <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#fff', lineHeight: 1.55 }}>
                  Public Test Phase — You are automatically playing with{' '}
                  <span className="gold">1,000,000,000 Test Gems</span>. Minecraft Account Linking launches soon!
                </p>

                {user && (
                  <div
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: 6,
                      background: '#1E1A3D',
                      border: '1px solid #3E3771',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    <span style={{ color: '#ADA3EF' }}>
                      Account: <strong className="white">{user.username}</strong>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#FCA31E' }}>
                      <img src="/assets/icons/coin.png" height={15} width={15} alt="" />
                      {formatGems(user.balance)}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  className="bevel-gold"
                  style={{ height: 40, padding: '0 28px', fontSize: 13, marginTop: 4 }}
                  onClick={() => setAuthModalOpen(false)}
                >
                  CONTINUE PLAYING
                </button>
              </div>

              <div className="hr-signin-disclaimer">
                Your persistent test profile is secured automatically via HttpOnly cookies and device recognition. Full
                HugoSMP Minecraft verification &amp; bridge transfers launch right after testing!
              </div>
            </div>

            <div className="hr-signin-art">
              <div className="hr-signin-brand-stage">
                <HugoEmblem3D size={118} />
                <BrandWordmark size="signin" />
                <div className="hr-signin-gems-art" aria-hidden="true">
                  <img src="/assets/icons/coin.png" className="hr-signin-gem g1" alt="" draggable={false} />
                  <img src="/assets/icons/coinreverse.png" className="hr-signin-gem g2" alt="" draggable={false} />
                  <img src="/assets/icons/coin.png" className="hr-signin-gem g3" alt="" draggable={false} />
                </div>
              </div>
              <p className="hr-signin-confirm">
                By accessing <span className="bold white">HugoGambling</span>, I attest that I am at least 18 years old and
                have read the{' '}
                <Link to="/docs/tos" className="white bold strip" onClick={() => setAuthModalOpen(false)}>
                  Terms &amp; Conditions.
                </Link>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 2. Exact 1:1 HugoGambling VIP Rakeback / Rewards Modal */}
      {rewardsModalOpen && user && (() => {
        const rbPayload = rakebackData || user.rakebackDetails || null;
        const vipLevel = rbPayload?.vipLevel ?? xpToLevel(user.xp || 0);
        const vipBoostPct = rbPayload?.vipBoostPct ?? Number(((vipLevel - 1) * 0.5).toFixed(1));
        const tiers: { key: 'instant' | 'daily' | 'weekly' | 'monthly'; periodLabel: string; title: string; cooldownMs: number }[] = [
          { key: 'instant', periodLabel: '0s', title: 'Instant Rakeback', cooldownMs: 0 },
          { key: 'daily', periodLabel: '24 H', title: 'Daily Rakeback', cooldownMs: 86_400_000 },
          { key: 'weekly', periodLabel: '7 D', title: 'Weekly Rakeback', cooldownMs: 604_800_000 },
          { key: 'monthly', periodLabel: '30 D', title: 'Monthly Rakeback', cooldownMs: 2_592_000_000 },
        ];

        return (
          <div className="hr-modal-backdrop" onClick={() => setRewardsModalOpen(false)}>
            <div className="rb-box" onClick={(e) => e.stopPropagation()}>
              <div className="rb-header">
                <div className="rb-tab">
                  <img src="/assets/icons/rakeback.svg" height={15} width={14} alt="" />
                  <span>Rakeback</span>
                </div>
                <div className="rb-vip-chip">
                  <LevelBadge level={vipLevel} />
                  <span>VIP +{vipBoostPct}% BOOST</span>
                </div>
                <button type="button" className="hr-modal-close" style={{ marginLeft: 'auto' }} onClick={() => setRewardsModalOpen(false)}>
                  X
                </button>
              </div>

              <div className="rb-content">
                <div className="rb-banner">
                  <p className="rb-banner-title">
                    <span className="gold">Welcome to our VIP Program,</span> {user.username}
                  </p>
                  <p className="rb-banner-desc">
                    Welcome to HugoGambling&apos;s Rewards Program! Here you&apos;ll find our way of showing appreciation towards
                    our most loyal &amp; active Minecraft players.
                  </p>
                  <p className="rb-banner-sub">
                    Below, you can claim your instant, daily, weekly and monthly rakeback. Enjoy!
                  </p>
                  <img
                    src="/assets/art/goldswiggle.png"
                    alt=""
                    className="rb-banner-swiggle"
                  />
                  <img
                    src={mcBodyUrl(user.username, 210)}
                    alt=""
                    className="rb-banner-mascot"
                    onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
                  />
                </div>

                <div className="rb-tiers">
                  {tiers.map((t) => {
                    const info = rbPayload?.[t.key];
                    const unclaimed = Math.max(
                      0,
                      Math.floor(info ? info.unclaimedRakeback : (user.rakeback?.[t.key] || 0))
                    );
                    const minReq = info?.min ?? 100;
                    const canClaimAt = Number(info?.canClaimAt || 0);
                    const remainingMs = canClaimAt > rakebackNow ? canClaimAt - rakebackNow : 0;
                    const onCooldown = remainingMs > 0;
                    const active = unclaimed >= minReq && !onCooldown;
                    const isClaiming = claimingTier === t.key;

                    let barPct = 0;
                    if (active) {
                      barPct = 100;
                    } else if (onCooldown && t.cooldownMs > 0) {
                      barPct = Math.max(4, Math.min(99, ((t.cooldownMs - remainingMs) / t.cooldownMs) * 100));
                    } else if (unclaimed > 0) {
                      barPct = Math.max(4, Math.min(99, (unclaimed / minReq) * 100));
                    }

                    const statusText = isClaiming
                      ? 'CLAIMING...'
                      : active
                        ? 'CLAIM NOW'
                        : onCooldown
                          ? `CLAIM IN ${formatRakebackCountdown(remainingMs)}`
                          : `MIN ${minReq} GEMS TO CLAIM`;

                    return (
                      <div key={t.key} className={`rb-tier ${active ? 'active' : ''}`}>
                        <div className="rb-period">
                          <img src="/assets/art/rakebackarrows.png" height={87} width={87} alt="" className="rb-arrows" />
                          <span>{t.periodLabel}</span>
                        </div>

                        <button
                          type="button"
                          className={`rb-amount-box ${active ? 'active' : ''}`}
                          disabled={!active || isClaiming}
                          onClick={() => claimRakeback(t.key)}
                        >
                          <span className="rb-amount-label">CLAIM</span>
                          <span className="rb-amount-val">
                            <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
                            <span>
                              {formatGems(unclaimed)}
                              <span className="gray">{formatCents(unclaimed)}</span>
                            </span>
                          </span>
                        </button>

                        <div className="rb-claim-col">
                          <p className="rb-tier-name">{t.title}</p>
                          <div className="rb-diamond" />
                          <div className="rb-timer-track">
                            <div
                              className={`rb-timer-fill ${active ? 'ready' : onCooldown ? 'cooldown' : 'progress'}`}
                              style={{ width: `${barPct.toFixed(1)}%` }}
                            />
                          </div>
                          <button
                            type="button"
                            className={`rb-claim-btn ${active ? 'bevel-gold' : 'disabled-label'}`}
                            disabled={!active || isClaiming}
                            onClick={() => claimRakeback(t.key)}
                          >
                            {statusText}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 3. Free Coins Modal */}
      {freeCoinsModalOpen && (
        <div className="hr-modal-backdrop" onClick={() => setFreeCoinsModalOpen(false)}>
          <div className="fc-box" onClick={(e) => e.stopPropagation()}>
            <div className="fc-title">
              <span>
                CLAIM <span className="gold">FREE COINS</span>
              </span>
            </div>
            <button
              className="hr-modal-close"
              style={{ position: 'absolute', top: 16, right: 16 }}
              onClick={() => setFreeCoinsModalOpen(false)}
            >
              X
            </button>

            {testPhase && !isOwner ? (
              <div
                style={{
                  width: '100%',
                  maxWidth: 560,
                  padding: '22px 20px',
                  borderRadius: 10,
                  background: 'rgba(26, 22, 53, 0.72)',
                  border: '1px dashed rgba(252, 163, 30, 0.5)',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <span className="gold bold" style={{ fontSize: 13, letterSpacing: '0.06em' }}>
                  PUBLIC TEST PHASE ACTIVE
                </span>
                <p style={{ margin: 0, fontSize: 14, color: '#fff', lineHeight: 1.55 }}>
                  Every visitor automatically starts with <strong className="gold">1,000,000,000 Free Test Gems</strong>.
                  Affiliate codes, promo codes, and Minecraft Gem Gift Cards unlock right after testing!
                </p>
                <button
                  type="button"
                  className="bevel-gold"
                  style={{ height: 36, padding: '0 22px', fontSize: 12, marginTop: 4 }}
                  onClick={() => setFreeCoinsModalOpen(false)}
                >
                  GOT IT
                </button>
              </div>
            ) : (
              <>
                <div style={{ width: '100%', maxWidth: 600, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <p className="gold bold" style={{ fontSize: 13 }}>REDEEM AN AFFILIATE CODE</p>
                  <div className="fc-input-box">
                    <input
                      value={affInput}
                      onChange={(e) => setAffInput(e.target.value)}
                      placeholder='Enter affiliate code...'
                    />
                    <button className="bevel-gold" style={{ height: 32, padding: '0 16px', fontSize: 12 }} onClick={() => redeemCode(affInput)}>
                      REDEEM
                    </button>
                  </div>
                </div>

                <div style={{ width: '100%', maxWidth: 600, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <p className="gold bold" style={{ fontSize: 13 }}>REDEEM A PROMO OR GEM GIFT CARD CODE</p>
                  <div className="fc-input-box">
                    <input
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value)}
                      placeholder='Enter promo or gift card code...'
                    />
                    <button className="bevel-gold" style={{ height: 32, padding: '0 16px', fontSize: 12 }} onClick={() => redeemCode(promoInput)}>
                      REDEEM
                    </button>
                  </div>
                </div>

                <p style={{ maxWidth: 560, textAlign: 'center', fontSize: 14, color: '#D3CEF5' }}>
                  You can claim free Minecraft Gems by using an affiliate code, Minecraft Gem Gift Card, or redeeming promo
                  codes posted in our HugoSMP Discord!
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* 4. User Profile Inspect Modal */}
      {inspectUsername && (
        <div className="hr-modal-backdrop" onClick={() => setInspectUsername(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: 760,
              width: '100%',
              background: '#2C2952',
              borderRadius: 15,
              overflow: 'hidden',
              boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
              animation: 'hrModalPop .25s cubic-bezier(.22, 1, .36, 1)',
            }}
          >
            <div style={{ height: 60, background: '#322F5F', display: 'flex', alignItems: 'center', padding: '0 20px', gap: 14 }}>
              <button className="hr-modal-close" onClick={() => setInspectUsername(null)}>X</button>
              <img src="/assets/icons/user.svg" height={15} alt="" />
              <span style={{ fontWeight: 700, fontSize: 16 }}>USER PROFILE</span>
              {inspected && (
                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Avatar username={inspected.username} xp={inspected.xp} size={32} />
                  <span style={{ fontWeight: 700 }}>{inspected.username}</span>
                  <LevelBadge xp={inspected.xp} />
                </div>
              )}
            </div>

            <div style={{ padding: 26, display: 'flex', flexDirection: 'column', gap: 22, alignItems: 'center' }}>
              {!inspected ? (
                <p style={{ color: '#ADA3EF' }}>Loading profile…</p>
              ) : inspected.hidden || inspected.anon ? (
                <div style={{ textAlign: 'center', padding: '16px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                  <Avatar username="Anonymous" xp={inspected.xp} anon size={64} />
                  <p style={{ fontSize: 16, fontWeight: 800, color: '#fff' }}>Anonymous Player</p>
                  <p style={{ fontSize: 13, color: '#ADA3EF', maxWidth: 400 }}>
                    This player has Anonymous Mode enabled in their settings. Their identity, stats, and direct tipping are hidden.
                  </p>
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, width: '100%' }}>
                    {[
                      { label: 'TOTAL WAGERED', value: inspected.wagered, green: false },
                      { label: 'WITHDRAWN', value: inspected.withdrawn, green: false },
                      { label: 'DEPOSITED', value: inspected.deposited, green: false },
                      { label: 'TOTAL PROFIT', value: inspected.profit, green: inspected.profit >= 0 },
                    ].map((s) => (
                      <div
                        key={s.label}
                        style={{
                          height: 86,
                          borderRadius: 6,
                          background: s.green ? 'rgba(89,232,120,0.15)' : 'rgba(90,84,153,0.27)',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 18, fontWeight: 700 }}>
                          <img src="/assets/icons/coin.png" height={18} width={18} alt="" />
                          <span>{formatGems(s.value)}</span>
                        </div>
                        <span style={{ fontSize: 12, fontWeight: 700, color: s.green ? '#59E878' : '#ADA3EF' }}>{s.label}</span>
                      </div>
                    ))}
                  </div>

                  {user && user.username.toLowerCase() !== inspected.username.toLowerCase() && (
                    testPhase && !isOwner ? (
                      <p style={{ fontSize: 12, color: '#9A90D1', margin: 0 }}>
                        Player tipping is locked during the Public Test Phase.
                      </p>
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          maxWidth: 520,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          borderRadius: 5,
                          border: '1px dashed #464075',
                          background: 'rgba(0,0,0,0.14)',
                          padding: 12,
                        }}
                      >
                        <span
                          style={{
                            padding: '4px 10px',
                            background: 'rgba(90,84,153,0.35)',
                            borderRadius: 3,
                            fontSize: 12,
                            fontWeight: 700,
                            color: '#ADA3EF',
                          }}
                        >
                          TIP GEMS
                        </span>
                        <img src="/assets/icons/coin.png" height={16} alt="" />
                        <input
                          type="number"
                          value={tipAmount}
                          onChange={(e) => setTipAmount(e.target.value)}
                          placeholder="Amount..."
                          style={{
                            flex: 1,
                            background: 'none',
                            border: 'none',
                            outline: 'none',
                            color: '#fff',
                            fontFamily: 'Geogrotesque Wide, sans-serif',
                            fontWeight: 700,
                            fontSize: 14,
                          }}
                        />
                        <button className="bevel-gold" style={{ height: 30, padding: '0 16px', fontSize: 12 }} onClick={sendTip}>
                          TIP
                        </button>
                      </div>
                    )
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
