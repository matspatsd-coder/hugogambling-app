import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { playSound } from '../utils/sound';
import './SecondaryPages.css';

export const WithdrawPage: React.FC = () => {
  const { user, minecraftServers, testPhase, apiFetch, toast, setBalanceLocal, setAuthModalOpen, setSupportOpen } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gemsAmt, setGemsAmt] = useState('100000');
  const [busy, setBusy] = useState(false);

  const isOwner = user?.role === 'OWNER';
  const isLockedForVisitor = Boolean(testPhase && !isOwner);

  const selectedServer = minecraftServers.find((s) => s.id === selectedId);
  const numGems = Math.max(0, Math.floor(Number(gemsAmt) || 0));
  const mcReceive = selectedServer ? Math.floor((numGems / 1_000_000) * selectedServer.moneyPerMillionGems) : 0;

  async function handleWithdraw() {
    if (!user) return setAuthModalOpen(true);
    if (isLockedForVisitor) {
      toast('Withdrawals are locked during the Public Test Phase.', 'info');
      return;
    }
    if (!selectedServer) return;
    setBusy(true);
    try {
      const d = await apiFetch('/api/withdraw/mc', {
        method: 'POST',
        body: JSON.stringify({ serverId: selectedServer.id, gems: numGems }),
      });
      setBalanceLocal(d.balance);
      playSound('deposit', 0.7);
      toast(
        `Withdrawal requested! ${formatGems(d.tx.mcAmount)} ${selectedServer.currencyLabel} queued for ${d.tx.mcUsername}.`,
        'success'
      );
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lb-page">
      {/* 1:1 Gold Gradient Withdraw Header */}
      <div
        style={{
          height: 52,
          borderRadius: '10px 10px 0 0',
          background: 'linear-gradient(90deg, rgba(255,153,1,0.35) 0%, rgba(255,153,1,0.22) 30%, rgba(255,153,1,0.02) 90%)',
          display: 'flex',
          alignItems: 'center',
          padding: '0 18px',
          gap: 14,
        }}
      >
        <h1
          style={{
            margin: 0,
            fontSize: 22,
            fontWeight: 800,
            background: 'linear-gradient(to right, #FF9900, #F9AC39)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
          }}
        >
          WITHDRAW METHODS
        </h1>
        <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #BB8518 0%, rgba(170,115,26,0) 100%)' }} />
        <span style={{ fontSize: 12, fontWeight: 700, color: isLockedForVisitor ? '#FCA31E' : '#59e878' }}>
          {isLockedForVisitor ? 'LOCKED · PUBLIC TEST PHASE' : 'MINECRAFT IN-GAME PAYOUTS'}
        </span>
      </div>

      <div style={{ minHeight: 520, borderRadius: '0 0 10px 10px', background: 'rgba(45,42,85,0.58)', backdropFilter: 'blur(3px)', paddingBottom: 30 }}>
        {isLockedForVisitor && (
          <div
            style={{
              margin: '16px 18px 4px',
              padding: '16px 20px',
              borderRadius: 10,
              background: 'linear-gradient(135deg, rgba(252,163,30,0.16) 0%, rgba(45,39,85,0.85) 100%)',
              border: '1px dashed rgba(252,163,30,0.65)',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="gold bold" style={{ fontSize: 14, letterSpacing: '0.04em' }}>
                🔒 PUBLIC TEST PHASE — WITHDRAWALS LOCKED
              </span>
              <p style={{ margin: 0, fontSize: 13, color: '#D7D1FA', lineHeight: 1.5 }}>
                Your <strong className="white">1,000,000,000 Test Gems</strong> are exclusively for testing all 16 games and cannot be withdrawn.
                HugoSMP in-game payouts unlock when Mainnet goes live!
              </p>
            </div>
            <span
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                background: 'rgba(252,163,30,0.18)',
                border: '1px solid rgba(252,163,30,0.45)',
                color: '#FCA31E',
                fontSize: 11,
                fontWeight: 800,
                whiteSpace: 'nowrap',
              }}
            >
              UNLOCKS AT MAINNET LAUNCH
            </span>
          </div>
        )}

        {/* 1:1 Conic-Gold Active Tab (ZERO CRYPTO!) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: 16 }}>
          <button type="button" className="bevel mc-cashier-tab active" onClick={() => setSelectedId(null)}>
            MINECRAFT WITHDRAWS
          </button>

          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: '#ada3ef', fontWeight: 600 }}>
            <span>Having issues? Contact support here</span>
            <button type="button" className="bevel-light" style={{ width: 30, height: 30 }} onClick={() => setSupportOpen(true)}>
              💬
            </button>
          </div>
        </div>

        {selectedServer ? (
          <div style={{ padding: '16px 40px', display: 'flex', flexDirection: 'column', gap: 16, opacity: isLockedForVisitor ? 0.65 : 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: 700, color: '#ada3ef', flexWrap: 'wrap' }}>
              <button type="button" className="bevel" style={{ height: 28, padding: '0 10px', fontSize: 11 }} onClick={() => setSelectedId(null)}>
                ← BACK
              </button>
              <p>
                You have selected <span className="gold">{selectedServer.name}</span>
              </p>
              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="gold">Withdraw amount:</span>
                <img src="/assets/icons/coin.png" height={16} alt="" />
                <span className="white">{formatGems(numGems)}</span>
              </div>
            </div>

            <div style={{ width: '100%', height: 1, background: '#4b4887' }} />

            {/* Amount Input + MAX */}
            <div style={{ height: 48, borderRadius: 4, border: '1px dashed #b17818', background: '#2f2a54', padding: '0 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <img src="/assets/icons/coin.png" height={18} alt="" />
              <input
                type="number"
                min={selectedServer.minWithdrawGems}
                disabled={isLockedForVisitor}
                value={gemsAmt}
                onChange={(e) => setGemsAmt(e.target.value)}
                placeholder="0"
                style={{ flex: 1, background: 'none', border: 'none', outline: 'none', color: '#fff', fontFamily: 'Geogrotesque Wide, sans-serif', fontWeight: 800, fontSize: 15 }}
              />
              <button
                type="button"
                disabled={isLockedForVisitor}
                onClick={() => user && setGemsAmt(String(Math.floor(user.balance)))}
                style={{ background: 'none', border: 'none', color: '#fca31e', fontFamily: 'Geogrotesque Wide, sans-serif', fontWeight: 800, fontSize: 12, cursor: isLockedForVisitor ? 'not-allowed' : 'pointer' }}
              >
                MAX
              </button>
            </div>

            {/* YOU'LL RECEIVE IN-GAME Box */}
            <div
              style={{
                width: '100%',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderRadius: 5,
                border: '1px dashed #4b4887',
                background: 'rgba(0,0,0,0.18)',
              }}
            >
              <span style={{ color: '#837ec1', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em' }}>
                YOU&apos;LL RECEIVE IN-GAME
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 20, fontWeight: 800 }}>
                <img src={selectedServer.icon} height={32} alt="" />
                <span className="white">
                  {formatGems(mcReceive)} {selectedServer.currencyLabel}
                </span>
              </div>
            </div>

            <p style={{ color: '#ada3ef', fontSize: 13 }}>
              Sent in-game to <strong className="white">{user ? user.mcUsername || user.username : 'YourName'}</strong> on{' '}
              <strong className="white">{selectedServer.serverIp}</strong> once HugoSMP Mainnet launches.
            </p>

            <button
              type="button"
              className="bevel-gold"
              style={{ height: 42, width: 250, alignSelf: 'center', fontSize: 14, marginTop: 6, opacity: isLockedForVisitor ? 0.55 : 1 }}
              disabled={busy || isLockedForVisitor}
              onClick={handleWithdraw}
            >
              {isLockedForVisitor ? 'LOCKED IN TEST PHASE' : 'WITHDRAW TO MINECRAFT'}
            </button>
          </div>
        ) : (
          <div style={{ padding: '6px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
            {minecraftServers.map((s) => (
              <button
                key={s.id}
                type="button"
                className="mc-method-card"
                onClick={() => {
                  setSelectedId(s.id);
                  playSound('click', 0.35);
                }}
              >
                <img src={s.icon} height={58} alt={s.name} />
                <span style={{ fontSize: 16, fontWeight: 800 }}>{s.name}</span>
                <span style={{ fontSize: 11, color: '#ada3ef' }}>
                  1M Gems = {formatGems(s.moneyPerMillionGems)} {s.currencyLabel}
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: isLockedForVisitor ? '#FCA31E' : s.botOnline ? '#59e878' : '#e2564d' }}>
                  {isLockedForVisitor ? '🔒 TEST PHASE LOCKED' : `● ${s.botOnline ? 'READY' : 'OFFLINE'}`}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
