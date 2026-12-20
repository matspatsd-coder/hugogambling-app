import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents } from '../utils/format';
import { playSound } from '../utils/sound';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import './SecondaryPages.css';

export const AffiliatesPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();
  const [data, setData] = useState<any>(null);
  const [newCode, setNewCode] = useState('');

  const load = () => {
    if (!user) return;
    apiFetch('/api/affiliates')
      .then((d) => {
        setData(d);
        setNewCode(d.referralCode || '');
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [user]);

  async function saveCode() {
    try {
      const d = await apiFetch('/api/affiliates/code', {
        method: 'POST',
        body: JSON.stringify({ code: newCode }),
      });
      toast(`Referral code updated to "${d.referralCode}"!`, 'success');
      playSound('click', 0.45);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function claimEarnings() {
    try {
      const d = await apiFetch('/api/affiliates/claim', { method: 'POST' });
      setBalanceLocal(d.balance);
      playSound('win', 0.8);
      toast(`Claimed +${formatGems(d.claimed)} affiliate Gems!`, 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  if (!user) {
    return (
      <div className="lb-page">
        <div className="af-banner" style={{ marginBottom: 24 }}>
          <img className="lb-art" src="/assets/art/greenswiggle.png" alt="" />
          <img className="lb-art right" src="/assets/art/greenswiggle.png" alt="" />
          <h1 className="af-title">AFFILIATES</h1>
          <p className="lb-desc">Sign in with your Minecraft account to access your referral link &amp; 5% earnings.</p>
          <button type="button" className="bevel-gold" style={{ height: 40, padding: '0 26px', marginTop: 8, position: 'relative', zIndex: 2 }} onClick={() => setAuthModalOpen(true)}>
            SIGN IN
          </button>
        </div>
      </div>
    );
  }

  const refLink = `${window.location.origin}/?ref=${data?.referralCode || user.referralCode}`;

  return (
    <div className="lb-page" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* 1:1 Neon-Green Dashed Affiliates Banner */}
      <div className="af-banner">
        <img className="lb-art" src="/assets/art/greenswiggle.png" alt="" />
        <img className="lb-art right" src="/assets/art/greenswiggle.png" alt="" />
        <img className="lb-coin c1" src="/assets/icons/coin.png" alt="" />
        <img className="lb-coin c2" src="/assets/icons/coin.png" alt="" />
        <img className="lb-coin c3" src="/assets/icons/coin.png" alt="" />
        <img className="lb-coin c4" src="/assets/icons/coin.png" alt="" />

        <h1 className="af-title">AFFILIATES</h1>
        <p className="lb-desc">
          Invite HugoSMP players — earn <span className="green">5% of the house edge</span> plus a 500,000
          Gems bonus per active referral!
        </p>
      </div>

      {/* 1:1 4 Stat Cards */}
      <div className="af-stats">
        <div className="af-stat">
          <p>{data?.totalReferrals || 0}</p>
          <p style={{ color: '#ada3ef', fontSize: 13, fontWeight: 600 }}>TOTAL REFERRALS</p>
        </div>

        <div className="af-stat">
          <p style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <img src="/assets/icons/coin.png" height={20} alt="" />
            <span>{formatGems(data?.totalWagered || 0)}</span>
          </p>
          <p style={{ color: '#ada3ef', fontSize: 13, fontWeight: 600 }}>TOTAL WAGERED</p>
        </div>

        <div className="af-stat">
          <p style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <img src="/assets/icons/coin.png" height={20} alt="" />
            <span>{formatGems(data?.totalEarnings || 0)}</span>
          </p>
          <p style={{ color: '#ada3ef', fontSize: 13, fontWeight: 600 }}>TOTAL EARNINGS</p>
        </div>

        <div className="af-stat green-card">
          <div>
            <p style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#59e878' }}>
              <img src="/assets/icons/coin.png" height={20} alt="" />
              <span>{formatGems(data?.claimable || 0)}</span>
            </p>
            <p style={{ color: '#59e878', fontSize: 12, fontWeight: 700, marginTop: 4 }}>CLAIMABLE GEMS</p>
          </div>
          <button type="button" className="af-claim-btn" disabled={!(data?.claimable > 0)} onClick={claimEarnings}>
            CLAIM
          </button>
        </div>
      </div>

      {/* Referral Link & Custom Code */}
      <div className="af-settings-grid">
        <div className="af-setting-box">
          <span style={{ color: '#ada3ef', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>REFERRAL LINK</span>
          <input readOnly value={refLink} />
          <button
            type="button"
            className="bevel-purple"
            style={{ height: 32, padding: '0 14px', fontSize: 12 }}
            onClick={() => {
              navigator.clipboard?.writeText(refLink).catch(() => {});
              playSound('click', 0.35);
              toast('Referral link copied!', 'success');
            }}
          >
            COPY
          </button>
        </div>

        <div className="af-setting-box">
          <span style={{ color: '#ada3ef', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>YOUR CODE</span>
          <input value={newCode} onChange={(e) => setNewCode(e.target.value)} />
          <button type="button" className="bevel-gold" style={{ height: 32, padding: '0 16px', fontSize: 12 }} onClick={saveCode}>
            SET CODE
          </button>
        </div>
      </div>

      {/* Referrals Table */}
      <div>
        <div className="lb-table-header">
          <div className="lb-table-col" style={{ flex: '1.5 1 0' }}>
            <p>PLAYER</p>
          </div>
          <div className="lb-table-col">
            <p>DATE REFERRED</p>
          </div>
          <div className="lb-table-col">
            <p>WAGERED</p>
          </div>
          <div className="lb-table-col">
            <p>EARNINGS</p>
          </div>
        </div>

        {!data?.referrals?.length ? (
          <div className="cf-empty">No referred Minecraft players yet — share your code to earn free Gems!</div>
        ) : (
          data.referrals.map((r: any) => (
            <div key={r.id} className="lb-table-row" style={{ cursor: 'default' }}>
              <div className="lb-table-col" style={{ flex: '1.5 1 0' }}>
                <Avatar username={r.username} xp={r.xp} size={28} />
                <span className="white">{r.username}</span>
                <LevelBadge xp={r.xp} />
              </div>
              <div className="lb-table-col">{new Date(r.createdAt).toLocaleDateString()}</div>
              <div className="lb-table-col">
                <img src="/assets/icons/coin.png" height={14} alt="" />
                <span className="white">{formatGems(r.wagered)}</span>
              </div>
              <div className="lb-table-col">
                <img src="/assets/icons/coin.png" height={14} alt="" />
                <span className="green">
                  +{formatGems(r.earnings)}
                  <span className="gray">{formatCents(r.earnings)}</span>
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
