import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { playSound } from '../utils/sound';
import './SecondaryPages.css';

export const DepositPage: React.FC = () => {
  const [params] = useSearchParams();
  const { user, minecraftServers, testPhase, apiFetch, toast, setBalanceLocal, setAuthModalOpen, setSupportOpen } = useApp();

  const [tab, setTab] = useState<'all' | 'mc' | 'promo'>(
    params.get('method') === 'promo' || params.get('method') === 'giftcard' ? 'promo' : 'all'
  );
  const [selectedId, setSelectedId] = useState<string | null>(params.get('method') || null);
  const [mcAmount, setMcAmount] = useState('1000000');
  const [promoCode, setPromoCode] = useState('');
  const [busy, setBusy] = useState(false);

  const isOwner = user?.role === 'OWNER';
  const isLockedForVisitor = Boolean(testPhase && !isOwner);

  const selectedServer = minecraftServers.find((s) => s.id === selectedId);
  const numMc = Math.max(0, Math.floor(Number(mcAmount) || 0));
  const gemsOut = selectedServer ? Math.floor((numMc / selectedServer.moneyPerMillionGems) * 1_000_000) : 0;
  const payCmd = selectedServer ? `/pay ${selectedServer.botName} ${numMc || 100000}` : '';

  function copyCommand() {
    if (isLockedForVisitor) {
      toast('Deposits are locked during Public Test Phase — enjoy your 1B Test Gems!', 'info');
      return;
    }
    navigator.clipboard?.writeText(payCmd).catch(() => {});
    toast(`Copied "${payCmd}" — paste in Minecraft chat!`, 'success');
    playSound('click', 0.4);
  }

  async function redeemPromo() {
    if (!user) return setAuthModalOpen(true);
    if (isLockedForVisitor) {
      toast('Promo & Gift Codes are locked during the Public Test Phase.', 'info');
      return;
    }
    if (!promoCode.trim()) return;
    setBusy(true);
    try {
      const d = await apiFetch('/api/deposit/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: promoCode }),
      });
      setBalanceLocal(d.balance);
      setPromoCode('');
      playSound('deposit', 0.7);
      toast(d.message, 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lb-page">
      {/* 1:1 Gold Gradient Deposit Header */}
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
          DEPOSIT METHODS
        </h1>
        <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #BB8518 0%, rgba(170,115,26,0) 100%)' }} />
        <span style={{ fontSize: 12, fontWeight: 700, color: isLockedForVisitor ? '#FCA31E' : '#59e878' }}>
          {isLockedForVisitor ? 'LOCKED · PUBLIC TEST PHASE' : '100% MINECRAFT IN-GAME ONLY'}
        </span>
      </div>

      {/* Body Container */}
      <div style={{ minHeight: 540, borderRadius: '0 0 10px 10px', background: 'rgba(45,42,85,0.58)', backdropFilter: 'blur(3px)', paddingBottom: 30 }}>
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
                🔒 PUBLIC TEST PHASE — DEPOSITS LOCKED
              </span>
              <p style={{ margin: 0, fontSize: 13, color: '#D7D1FA', lineHeight: 1.5 }}>
                Every visitor starts automatically with <strong className="white">1,000,000,000 Test Gems</strong> to play all 16 games!
                Real HugoSMP in-game deposits &amp; promo codes unlock at HugoSMP Mainnet Launch.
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
              1B FREE TEST BUDGET ACTIVE
            </span>
          </div>
        )}

        {/* 1:1 Conic-Gold Active Tabs (ZERO CRYPTO!) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: 16 }}>
          {[
            { id: 'all', label: 'ALL' },
            { id: 'mc', label: 'MINECRAFT DEPOSITS' },
            { id: 'promo', label: 'GIFT / PROMO CODES' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id as any);
                setSelectedId(t.id === 'promo' ? 'promo' : null);
                playSound('click', 0.3);
              }}
              className={`bevel mc-cashier-tab ${tab === t.id ? 'active' : ''}`}
            >
              {t.label}
            </button>
          ))}

          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: '#ada3ef', fontWeight: 600 }}>
            <span>Having issues? Contact support here</span>
            <button type="button" className="bevel-light" style={{ width: 30, height: 30 }} onClick={() => setSupportOpen(true)} title="Live Support">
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
                You have selected <span className="gold">{selectedServer.name}</span> ({selectedServer.serverIp})
              </p>
              <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, color: isLockedForVisitor ? '#FCA31E' : selectedServer.botOnline ? '#59e878' : '#e2564d' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: isLockedForVisitor ? '#FCA31E' : selectedServer.botOnline ? '#59e878' : '#e2564d' }} />
                {isLockedForVisitor ? 'LOCKED (TEST PHASE)' : selectedServer.botOnline ? `BOT ${selectedServer.botName} ONLINE` : 'BOT OFFLINE'}
              </span>
            </div>

            <div style={{ width: '100%', height: 1, background: '#4b4887' }} />

            <p style={{ fontSize: 12, fontWeight: 700, color: '#ada3ef' }}>
              YOUR MINECRAFT NAME:{' '}
              <span className="white" style={{ fontSize: 15, marginLeft: 6 }}>
                {user ? user.mcUsername || user.username : 'Loading session...'}
              </span>
            </p>

            {/* Converter Inputs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
              <div style={{ height: 48, borderRadius: 4, border: '1px dashed #b17818', background: '#2f2a54', padding: '0 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <img src={selectedServer.icon} height={24} alt="" />
                <input
                  type="number"
                  min={selectedServer.minDepositMoney}
                  value={mcAmount}
                  disabled={isLockedForVisitor}
                  onChange={(e) => setMcAmount(e.target.value)}
                  style={{ flex: 1, background: 'none', border: 'none', outline: 'none', color: '#fff', fontFamily: 'Geogrotesque Wide, sans-serif', fontWeight: 800, fontSize: 14 }}
                />
                <span style={{ color: '#ada3ef', fontSize: 11, fontWeight: 700 }}>{selectedServer.currencyLabel}</span>
              </div>

              <div style={{ height: 48, borderRadius: 4, border: '1px solid #423b78', background: '#242046', padding: '0 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ color: '#ada3ef', fontSize: 11, fontWeight: 700 }}>YOU RECEIVE</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 16, fontWeight: 800, color: '#59e878' }}>
                  <img src="/assets/icons/coin.png" height={17} alt="" />
                  {formatGems(gemsOut)} GEMS
                </span>
              </div>
            </div>

            {/* Copyable In-Game /pay Command Box */}
            <button
              type="button"
              onClick={copyCommand}
              disabled={isLockedForVisitor}
              title={isLockedForVisitor ? 'Locked during Public Test Phase' : 'Click to copy'}
              style={{
                width: '100%',
                minHeight: 54,
                padding: '10px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                border: '1px solid #b17818',
                borderRadius: 5,
                background: 'rgba(0,0,0,0.34)',
                cursor: isLockedForVisitor ? 'not-allowed' : 'pointer',
                color: '#fff',
                fontFamily: 'Consolas, monospace',
                fontSize: 16,
                fontWeight: 700,
              }}
            >
              <span>{isLockedForVisitor ? 'LOCKED DURING PUBLIC TEST PHASE' : payCmd}</span>
              <span className="gold" style={{ fontFamily: 'Geogrotesque Wide, sans-serif', fontSize: 11 }}>
                {isLockedForVisitor ? 'COMING AT LAUNCH' : 'CLICK TO COPY'}
              </span>
            </button>

            <p style={{ color: '#ada3ef', fontSize: 13, lineHeight: 1.6 }}>
              Join <strong className="white">{selectedServer.serverIp}</strong> on your Minecraft account{' '}
              <strong className="white">{user?.mcUsername || 'YourName'}</strong> and run the command above once mainnet launches. You&apos;ll get{' '}
              <img src="/assets/icons/coin.png" height={13} alt="" style={{ verticalAlign: -2 }} />{' '}
              <strong className="white">1,000,000 Gems</strong> per{' '}
              <strong className="white">
                {formatGems(selectedServer.moneyPerMillionGems)} {selectedServer.currencyLabel}
              </strong>
              .
            </p>
          </div>
        ) : selectedId === 'promo' || selectedId === 'giftcard' || tab === 'promo' ? (
          <div style={{ padding: '20px 40px', display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 680 }}>
            <p style={{ fontSize: 14, fontWeight: 700, color: '#ada3ef' }}>
              You have selected <span className="gold">GIFT / PROMO CODE</span>
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <input
                value={promoCode}
                disabled={isLockedForVisitor}
                onChange={(e) => setPromoCode(e.target.value)}
                placeholder={isLockedForVisitor ? 'LOCKED DURING PUBLIC TEST PHASE' : 'ENTER PROMO OR GIFT CODE'}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: 4,
                  border: '1px solid #423b74',
                  background: '#241f46',
                  color: '#fff',
                  padding: '0 14px',
                  fontFamily: 'Geogrotesque Wide, sans-serif',
                  fontSize: 13,
                  fontWeight: 700,
                  opacity: isLockedForVisitor ? 0.6 : 1,
                }}
              />
              <button
                type="button"
                className="bevel-gold"
                style={{ height: 44, padding: '0 22px', fontSize: 13, opacity: isLockedForVisitor ? 0.55 : 1 }}
                disabled={busy || isLockedForVisitor}
                onClick={redeemPromo}
              >
                {isLockedForVisitor ? 'LOCKED' : 'REDEEM'}
              </button>
            </div>
            <p style={{ fontSize: 12, color: '#9f9ac8' }}>
              Promo codes &amp; Minecraft Gift Cards unlock after the Public Test Phase ends.
            </p>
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
                <span style={{ fontSize: 11, color: '#ada3ef', fontWeight: 600 }}>
                  {formatGems(s.moneyPerMillionGems)} {s.currencyLabel} = 1M Gems
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: isLockedForVisitor ? '#FCA31E' : s.botOnline ? '#59e878' : '#e2564d' }}>
                  {isLockedForVisitor ? '🔒 TEST PHASE LOCKED' : `● ${s.botOnline ? 'ONLINE' : 'OFFLINE'}`}
                </span>
              </button>
            ))}

            <button
              type="button"
              className="mc-method-card"
              style={{ borderColor: 'rgba(252,163,30,0.42)' }}
              onClick={() => {
                setSelectedId('promo');
                playSound('click', 0.35);
              }}
            >
              <img src="/assets/icons/fancycoin.png" height={58} alt="Promo Code" />
              <span className="gold" style={{ fontSize: 16, fontWeight: 800 }}>
                PROMO / GIFT CODE
              </span>
              <span style={{ fontSize: 11, color: isLockedForVisitor ? '#FCA31E' : '#ada3ef', fontWeight: 600 }}>
                {isLockedForVisitor ? '🔒 Unlocks at Launch' : 'Instant Free Server Gems'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
