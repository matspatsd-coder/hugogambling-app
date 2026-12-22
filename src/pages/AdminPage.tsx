import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { playSound } from '../utils/sound';

// Exact port of HugoGambling's 02_dashboard_chart_canvas.js HTML5 Canvas 2D Player Area Chart + Hover Tooltip
const DashboardPlayerChart: React.FC<{ data: { from: string; to: string; players: number }[] }> = ({ data }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hovered, setHovered] = useState<any>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data.length) return;
    const parent = canvas.parentElement;

    const draw = () => {
      if (!parent) return;
      canvas.width = parent.clientWidth;
      canvas.height = parent.clientHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const padTop = 14, padLeft = 14, padRight = 14;
      const w = canvas.width - padLeft - padRight;
      const h = canvas.height - padTop - 10;
      const maxP = Math.max(1, ...data.map((d) => d.players));

      // Area fill
      ctx.fillStyle = 'rgba(60, 50, 126, 0.35)';
      ctx.beginPath();
      ctx.moveTo(padLeft, padTop + (1 - data[0].players / maxP) * h);
      for (let i = 1; i < data.length; i++) {
        const px = padLeft + (i / Math.max(1, data.length - 1)) * w;
        const py = padTop + (1 - data[i].players / maxP) * h;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(padLeft + w, padTop + h);
      ctx.lineTo(padLeft, padTop + h);
      ctx.closePath();
      ctx.fill();

      // Line stroke
      ctx.strokeStyle = '#6155A1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      data.forEach((d, i) => {
        const px = padLeft + (i / Math.max(1, data.length - 1)) * w;
        const py = padTop + (1 - d.players / maxP) * h;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      // Gridlines
      ctx.strokeStyle = 'rgba(67, 61, 107, 0.75)';
      ctx.lineWidth = 1;
      for (let i = 1; i < data.length - 1; i++) {
        const px = padLeft + (i / Math.max(1, data.length - 1)) * w;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, padTop + h);
        ctx.stroke();
      }
      const rows = Math.min(5, maxP);
      for (let i = 1; i <= rows; i++) {
        const py = padTop + (1 - i / rows) * h;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(canvas.width, py);
        ctx.stroke();
      }

      // White data dots (r=4px)
      ctx.fillStyle = 'white';
      data.forEach((d, i) => {
        const px = padLeft + (i / Math.max(1, data.length - 1)) * w;
        const py = padTop + (1 - d.players / maxP) * h;
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    draw();
    window.addEventListener('resize', draw);

    const onMove = (ev: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left;
      const my = ev.clientY - rect.top;
      const padTop = 14, padLeft = 14, padRight = 14;
      const w = canvas.width - padLeft - padRight;
      const h = canvas.height - padTop - 10;
      const maxP = Math.max(1, ...data.map((d) => d.players));
      let found = null;
      for (let i = 0; i < data.length; i++) {
        const px = padLeft + (i / Math.max(1, data.length - 1)) * w;
        const py = padTop + (1 - data[i].players / maxP) * h;
        if (Math.hypot(mx - px, my - py) < 12) {
          found = { ...data[i], x: px, y: py };
          break;
        }
      }
      setHovered(found);
    };

    canvas.addEventListener('mousemove', onMove);
    return () => {
      window.removeEventListener('resize', draw);
      canvas.removeEventListener('mousemove', onMove);
    };
  }, [data]);

  return (
    <div style={{ width: '100%', height: 240, position: 'relative', background: '#1A1635', borderRadius: 8, border: '1px solid #3A336D' }}>
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      {hovered && (
        <div
          style={{
            position: 'absolute',
            left: Math.min(Math.max(10, hovered.x - 95), 500),
            top: Math.max(8, hovered.y - 76),
            width: 190,
            borderRadius: 7,
            background: '#231F43',
            border: '1px solid #6155A1',
            padding: '10px 12px',
            textAlign: 'center',
            color: '#ADA3EF',
            fontSize: 13,
            fontWeight: 700,
            pointerEvents: 'none',
          }}
        >
          <p>{hovered.from} - {hovered.to}</p>
          <p className="white" style={{ marginTop: 4 }}>{hovered.players} Players</p>
        </div>
      )}
    </div>
  );
};

const FEATURE_LABELS: Record<string, string> = {
  testModeExcludeLeaderboard: 'Test Mode: Exclude Guests from Leaderboard',
  deposits: 'Deposits (Master Switch)',
  withdraws: 'Withdrawals (Master Switch)',
  hugosmpDeposits: 'HugoSMP Deposits',
  hugosmpWithdrawals: 'HugoSMP Withdrawals',
  chat: 'Live Chat',
  rain: 'Chat Rain',
  tips: 'Player Tips',
  rakeback: 'VIP Rakeback',
  affiliates: 'Affiliates',
  promocodes: 'Promo Codes',
  giftCards: 'MC Gem Gift Cards',
  cases: 'Cases',
  battles: 'Case Battles',
  crash: 'Crash',
  roulette: 'Roulette',
  jackpot: 'Jackpot',
  coinflip: 'Coinflip',
  mines: 'Mines',
  blackjack: 'Blackjack',
  towers: 'Towers',
  plinko: 'Plinko',
  duels: 'Dice Duels',
  chicken: 'Chicken',
  upgrader: 'Upgrader',
  slider: 'Slider',
  rps: 'Rock Paper Scissors',
  keno: 'Keno',
  pool: '8-Ball Pool',
  russianRoulette: 'Russian Roulette',
  uno: 'UNO',
  moles: 'Moles',
  slide: 'Slide',
  leaderboard: 'Leaderboard',
};

const GIFT_PRESETS = [100_000, 250_000, 500_000, 1_000_000, 5_000_000];

export const AdminPage: React.FC = () => {
  const { user, apiFetch, toast, refreshBootstrap } = useApp();
  const [tab, setTab] = useState<'dashboard' | 'hugobot' | 'cashier' | 'users' | 'features' | 'filter' | 'rain'>('dashboard');
  const [data, setData] = useState<any>(null);
  const [statsbook, setStatsbook] = useState<any>(null);
  const [affiliates, setAffiliates] = useState<any[]>([]);

  // HugoBot state
  const [hbData, setHbData] = useState<any>(null);
  const [hbCashier, setHbCashier] = useState<any>(null);
  const [hbPays, setHbPays] = useState<any[]>([]);
  const [hbServerFilter, setHbServerFilter] = useState<'all' | 'hugosmp'>('all');
  const [activeConsoleBotId, setActiveConsoleBotId] = useState<string | null>(null);
  const [consoleCmd, setConsoleCmd] = useState('');
  const [payBotId, setPayBotId] = useState('');
  const [payPlayer, setPayPlayer] = useState('');
  const [payAmount, setPayAmount] = useState('100000');
  const [newBotEmail, setNewBotEmail] = useState('');
  const [newBotServer, setNewBotServer] = useState<'hugosmp'>('hugosmp');
  const [newBotBackup, setNewBotBackup] = useState(false);
  const [proxyText, setProxyText] = useState('');
  const [proxyPings, setProxyPings] = useState<Record<string, string>>({});
  const [topUpInput, setTopUpInput] = useState('');
  const [maxPayHugo, setMaxPayHugo] = useState('50000000');

  // Gift Cards state
  const [gcAmount, setGcAmount] = useState(250_000);
  const [gcQty, setGcQty] = useState('5');
  const [lastCreatedCodes, setLastCreatedCodes] = useState<string[]>([]);

  // Features & Bonus state
  const [depositBonusPct, setDepositBonusPct] = useState('10');

  // Chat Word Filter state
  const [phraseInput, setPhraseInput] = useState('');
  const [phraseSearch, setPhraseSearch] = useState('');

  // Rain & Promo state
  const [promoCode, setPromoCode] = useState('');
  const [promoAmt, setPromoAmt] = useState('100000');
  const [rainAmt, setRainAmt] = useState('50000');
  const [rainAddAmt, setRainAddAmt] = useState('25000');

  const isStaff = Boolean(user && user.role === 'OWNER');

  const load = useCallback(() => {
    if (!isStaff) return;
    apiFetch('/api/admin/overview')
      .then((d) => {
        setData(d);
        if (d.minecraftServers?.[0]) {
          setDepositBonusPct(String(d.minecraftServers[0].depositBonusPercent ?? 10));
        }
      })
      .catch((e) => toast(e.message, 'error'));
    apiFetch('/api/admin/statsbook').then(setStatsbook).catch(() => {});
  }, [isStaff, apiFetch, toast]);

  const loadHugoBot = useCallback(() => {
    if (!isStaff) return;
    apiFetch('/api/admin/hugobot')
      .then((d) => {
        setHbData(d);
        if (!payBotId && d.bots?.[0]?.id) setPayBotId(d.bots[0].id);
        if (d.settings?.maxPerPay) {
          setMaxPayHugo(String(d.settings.maxPerPay.hugosmp ?? 50_000_000));
        }
        if (Array.isArray(d.settings?.topUpNames)) {
          setTopUpInput(d.settings.topUpNames.join(', '));
        }
      })
      .catch(() => {});
    apiFetch('/api/admin/hugobot/cashier').then(setHbCashier).catch(() => {});
    apiFetch('/api/admin/hugobot/pays').then((d) => setHbPays(d.pays || [])).catch(() => {});
  }, [isStaff, apiFetch, payBotId]);

  const loadAffiliates = useCallback(() => {
    if (!isStaff) return;
    apiFetch('/api/admin/users/affiliates').then((d) => setAffiliates(d.affiliates || [])).catch(() => {});
  }, [isStaff, apiFetch]);

  useEffect(() => {
    if (isStaff) load();
  }, [isStaff, load]);

  useEffect(() => {
    if (!isStaff) return;
    if (tab === 'hugobot') loadHugoBot();
    if (tab === 'users') loadAffiliates();
  }, [tab, isStaff, loadHugoBot, loadAffiliates]);

  if (!isStaff) {
    return (
      <div style={{ maxWidth: 460, margin: '80px auto', padding: '36px 28px', borderRadius: 12, background: '#262147', border: '1px solid #3E3771', textAlign: 'center' }}>
        <span style={{ fontSize: 44, fontWeight: 900, color: '#FCA31E' }}>404</span>
        <h2 style={{ marginTop: 8 }}>Not Found</h2>
        <p style={{ color: '#ADA3EF', marginTop: 8, fontSize: 13 }}>The page you are looking for does not exist.</p>
      </div>
    );
  }

  /* --- Cashier & Bridge Actions --- */
  async function withdrawAction(id: string, action: 'approve' | 'queue_bot' | 'decline') {
    try {
      await apiFetch(`/api/admin/withdrawals/${id}/action`, { method: 'POST', body: JSON.stringify({ action }) });
      toast(`Withdrawal ${action}d!`, 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  async function updateServer(srv: any) {
    try {
      await apiFetch(`/api/admin/servers/${srv.id}`, { method: 'POST', body: JSON.stringify(srv) });
      toast(`Updated ${srv.name} bridge settings!`, 'success');
      load();
      refreshBootstrap();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  async function createGiftCards() {
    try {
      const d = await apiFetch('/api/admin/cashier/createGiftCards', {
        method: 'POST',
        body: JSON.stringify({ amount: gcAmount, quantity: Number(gcQty) }),
      });
      setLastCreatedCodes(d.codes || []);
      playSound('win', 0.5);
      toast(`Created ${d.codes?.length || 0} Minecraft Gem Gift Cards!`, 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  function downloadGiftCardsTxt() {
    if (!lastCreatedCodes.length) return;
    const blob = new Blob([lastCreatedCodes.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hugogambling-gem-giftcards-${gcAmount}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /* --- HugoBot Actions --- */
  async function botToggle(id: string, action: 'start' | 'stop' | 'pause' | 'sleep') {
    try {
      await apiFetch(`/api/admin/hugobot/${id}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ action, minutes: 60 }),
      });
      playSound('click', 0.4);
      toast(`Bot action "${action}" applied.`, 'success');
      loadHugoBot();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  async function botSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConsoleBotId || !consoleCmd.trim()) return;
    try {
      await apiFetch(`/api/admin/hugobot/${activeConsoleBotId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ message: consoleCmd.trim() }),
      });
      setConsoleCmd('');
      loadHugoBot();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function botManualPay(e: React.FormEvent) {
    e.preventDefault();
    if (!payBotId) return toast('Select a bot first.', 'error');
    try {
      await apiFetch(`/api/admin/hugobot/${payBotId}/pay`, {
        method: 'POST',
        body: JSON.stringify({ player: payPlayer, amount: Number(payAmount) }),
      });
      setPayPlayer('');
      playSound('deposit', 0.55);
      toast(`Bot sent /pay ${payPlayer} $${formatGems(Number(payAmount))}!`, 'success');
      loadHugoBot();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function addHugoBot(e: React.FormEvent) {
    e.preventDefault();
    if (!newBotEmail.trim()) return;
    try {
      await apiFetch('/api/admin/hugobot', {
        method: 'POST',
        body: JSON.stringify({ email: newBotEmail.trim(), server: newBotServer, backup: newBotBackup }),
      });
      setNewBotEmail('');
      toast('Minecraft Bot added to fleet!', 'success');
      loadHugoBot();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function deleteHugoBot(id: string) {
    try {
      await apiFetch(`/api/admin/hugobot/${id}`, { method: 'DELETE' });
      if (activeConsoleBotId === id) setActiveConsoleBotId(null);
      toast('Bot removed.', 'info');
      loadHugoBot();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function addProxies() {
    if (!proxyText.trim()) return;
    try {
      const d = await apiFetch('/api/admin/hugobot/proxies', {
        method: 'POST',
        body: JSON.stringify({ text: proxyText }),
      });
      setProxyText('');
      toast(`Added ${d.added} proxies (${d.duplicates} dupes, ${d.bad?.length || 0} invalid).`, 'success');
      loadHugoBot();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function testProxy(id: string) {
    setProxyPings((prev) => ({ ...prev, [id]: 'testing…' }));
    try {
      const d = await apiFetch(`/api/admin/hugobot/proxies/${id}/test`, { method: 'POST' });
      setProxyPings((prev) => ({ ...prev, [id]: `${d.ms}ms OK` }));
    } catch {
      setProxyPings((prev) => ({ ...prev, [id]: 'FAILED' }));
    }
  }

  async function deleteProxy(id: string) {
    try {
      await apiFetch(`/api/admin/hugobot/proxies/${id}`, { method: 'DELETE' });
      loadHugoBot();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function saveHugoBotSettings() {
    try {
      await apiFetch('/api/admin/hugobot/settings', {
        method: 'POST',
        body: JSON.stringify({
          maxPerPay: { hugosmp: Number(maxPayHugo) },
          topUpNames: topUpInput.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      toast('HugoBot payout settings saved!', 'success');
      loadHugoBot();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  /* --- Users, Features, Filter, Rain & Promo Actions --- */
  async function updateUserRecord(u: any, patch: Record<string, any>, msg: string) {
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: 'POST', body: JSON.stringify(patch) });
      toast(msg, 'success');
      load();
      if (tab === 'users') loadAffiliates();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  async function toggleFeature(key: string, enable: boolean) {
    try {
      await apiFetch(`/api/admin/features/${key}`, { method: 'POST', body: JSON.stringify({ enable }) });
      playSound('click', 0.35);
      toast(`${FEATURE_LABELS[key] || key}: ${enable ? 'ENABLED' : 'DISABLED'}`, 'info');
      load();
      refreshBootstrap();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  async function saveDepositBonus() {
    try {
      await apiFetch('/api/admin/rate/deposit-bonus', { method: 'POST', body: JSON.stringify({ percent: Number(depositBonusPct) }) });
      toast(`Global Minecraft deposit bonus set to +${depositBonusPct}%!`, 'success');
      load();
      refreshBootstrap();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  async function addPhrase(e: React.FormEvent) {
    e.preventDefault();
    if (!phraseInput.trim()) return;
    try {
      await apiFetch('/api/admin/phrases/add', { method: 'POST', body: JSON.stringify({ phrase: phraseInput.trim() }) });
      setPhraseInput('');
      toast('Added phrase to chat word filter.', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function removePhrase(id: string) {
    try {
      await apiFetch(`/api/admin/phrases/${id}/remove`, { method: 'POST' });
      toast('Phrase removed.', 'info');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function triggerRain() {
    try {
      await apiFetch('/api/admin/rain/trigger', { method: 'POST', body: JSON.stringify({ amount: Number(rainAmt) }) });
      toast('Triggered live Rain drop in chat!', 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  async function addToRainPot() {
    try {
      await apiFetch('/api/admin/rain/add', { method: 'POST', body: JSON.stringify({ amount: Number(rainAddAmt) }) });
      toast(`Added ${formatGems(Number(rainAddAmt))} Gems to Rain pot!`, 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  async function createPromo() {
    try {
      await apiFetch('/api/admin/promo', { method: 'POST', body: JSON.stringify({ code: promoCode, amount: Number(promoAmt), maxUses: 500 }) });
      setPromoCode('');
      toast('Promo code created!', 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  const filteredBots = (hbData?.bots || []).filter((b: any) => hbServerFilter === 'all' || b.server === hbServerFilter);
  const consoleBot = (hbData?.bots || []).find((b: any) => b.id === activeConsoleBotId) || null;
  const filteredPhrases = (data?.filterPhrases || []).filter(
    (p: any) => !phraseSearch.trim() || p.phrase.toLowerCase().includes(phraseSearch.trim().toLowerCase())
  );

  return (
    <div className="fadein" style={{ width: '100%', maxWidth: 1200, padding: '28px 0', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>
          ADMIN <span className="gold">PANEL</span>
        </h1>
        <span style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 4, background: 'rgba(89,232,120,0.16)', color: '#59E878' }}>
          MINECRAFT BRIDGE ONLY · CRYPTO REMOVED
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'dashboard', label: 'DASHBOARD' },
              { id: 'hugobot', label: 'HUGOBOT' },
              { id: 'cashier', label: 'MC CASHIER' },
              { id: 'users', label: 'USERS' },
              { id: 'features', label: 'FEATURES' },
              { id: 'filter', label: 'CHAT FILTER' },
              { id: 'rain', label: 'RAIN & PROMO' },
            ] as const
          ).map((t) => (
            <button key={t.id} className={tab === t.id ? 'bevel-gold' : 'bevel'} style={{ height: 34, padding: '0 13px', fontSize: 11 }} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {!data ? (
        <p style={{ color: '#ADA3EF' }}>Loading admin metrics…</p>
      ) : (
        <>
          {/* 1. DASHBOARD + STATSBOOK */}
          {tab === 'dashboard' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: 12 }}>
                {[
                  { label: 'TOTAL USERS', val: String(data.stats.totalUsers) },
                  { label: 'GUEST VISITORS', val: String(data.stats.guestUsers ?? 0) },
                  { label: 'ONLINE NOW', val: String(data.stats.onlineNow) },
                  { label: 'TOTAL WAGERED', val: formatGems(data.stats.totalWagered) },
                  { label: 'PENDING MC WITHDRAWS', val: String(data.stats.pendingWithdrawals) },
                ].map((s) => (
                  <div key={s.label} style={{ padding: 16, borderRadius: 8, background: 'rgba(90,84,153,0.28)', textAlign: 'center' }}>
                    <p style={{ fontSize: 20, fontWeight: 800 }}>{s.val}</p>
                    <p style={{ fontSize: 11, fontWeight: 700, color: '#ADA3EF', marginTop: 4 }}>{s.label}</p>
                  </div>
                ))}
              </div>

              <div style={{ padding: 18, borderRadius: 10, background: '#262147', border: '1px solid #3E3771' }}>
                <p style={{ fontSize: 14, fontWeight: 800, marginBottom: 12 }}>CONCURRENT PLAYERS (24H CANVAS 2D CHART)</p>
                <DashboardPlayerChart data={data.hourlyStats || []} />
              </div>

              {statsbook?.byGame && (
                <div style={{ padding: 18, borderRadius: 10, background: '#262147', border: '1px solid #3E3771' }}>
                  <p style={{ fontSize: 14, fontWeight: 800, marginBottom: 12 }}>STATSBOOK — PERFORMANCE BY GAME</p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
                    {Object.entries(statsbook.byGame).map(([g, st]: [string, any]) => {
                      const net = (st.wagered || 0) - (st.payout || 0);
                      return (
                        <div key={g} style={{ padding: 12, borderRadius: 6, background: '#1D183C', border: '1px solid #3A336D' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                            <strong style={{ textTransform: 'uppercase', fontSize: 13 }}>{g}</strong>
                            <span style={{ fontSize: 11, color: '#ADA3EF' }}>{st.bets} bets</span>
                          </div>
                          <p style={{ fontSize: 11, color: '#ADA3EF' }}>Wagered: <strong className="white">{formatGems(st.wagered)}</strong></p>
                          <p style={{ fontSize: 11, color: '#ADA3EF' }}>Payout: <strong className="white">{formatGems(st.payout)}</strong></p>
                          <p style={{ fontSize: 11, marginTop: 4, fontWeight: 800, color: net >= 0 ? '#59E878' : '#FF5141' }}>
                            House Net: {net >= 0 ? '+' : ''}{formatGems(net)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. HUGOBOT MINECRAFT BOT FLEET MANAGER */}
          {tab === 'hugobot' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {/* Server filter + Today stats */}
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                {(['all', 'hugosmp'] as const).map((s) => (
                  <button
                    key={s}
                    className={hbServerFilter === s ? 'bevel-gold' : 'bevel'}
                    style={{ height: 32, padding: '0 14px', fontSize: 11 }}
                    onClick={() => setHbServerFilter(s)}
                  >
                    {s === 'all' ? 'ALL SERVERS' : s.toUpperCase()}
                  </button>
                ))}
                <button className="bevel-light" style={{ height: 32, padding: '0 12px', fontSize: 11, marginLeft: 'auto' }} onClick={loadHugoBot}>
                  REFRESH FLEET
                </button>
              </div>

              {hbCashier?.today && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                  {Object.entries(hbCashier.today).map(([srv, t]: [string, any]) => (
                    <div key={srv} style={{ padding: 14, borderRadius: 8, background: '#262147', border: '1px solid #3E3771', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <p className="gold bold" style={{ fontSize: 13 }}>{srv.toUpperCase()} TODAY</p>
                        <p style={{ fontSize: 11, color: '#ADA3EF', marginTop: 3 }}>
                          Deposits: <strong className="green">{t.depositsCount}</strong> ({formatGems(t.depositsGems)} Gems)
                        </p>
                        <p style={{ fontSize: 11, color: '#ADA3EF' }}>
                          Withdraws: <strong className="gold">{t.withdrawsCount}</strong> ({formatGems(t.withdrawsGems)} Gems)
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Active Bots Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
                {filteredBots.map((bot: any) => {
                  const freeBal = Math.max(0, (bot.balance || 0) - (bot.reserved || 0));
                  return (
                    <div key={bot.id} style={{ padding: 16, borderRadius: 8, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            background: bot.status === 'online' ? '#59E878' : bot.status === 'sleeping' ? '#FCA31E' : '#E2564D',
                            boxShadow: bot.status === 'online' ? '0 0 8px #59E878' : undefined,
                          }}
                        />
                        <strong style={{ fontSize: 15 }}>{bot.username}</strong>
                        <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 3, background: '#363266', color: '#ADA3EF' }}>
                          {bot.server.toUpperCase()}
                        </span>
                        {bot.paused && (
                          <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 3, background: 'rgba(252,163,30,0.2)', color: '#FCA31E' }}>
                            PAUSED
                          </span>
                        )}
                        {bot.backup && (
                          <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 3, background: 'rgba(134,111,234,0.2)', color: '#B3A2FF' }}>
                            BACKUP
                          </span>
                        )}
                        <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 800, textTransform: 'uppercase', color: bot.status === 'online' ? '#59E878' : '#FCA31E' }}>
                          {bot.status}
                        </span>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, background: '#1D183C', padding: '8px 12px', borderRadius: 5 }}>
                        <span style={{ color: '#ADA3EF' }}>In-Game Bal: <strong className="white">${formatGems(bot.balance)}</strong></span>
                        <span style={{ color: '#ADA3EF' }}>Free: <strong className="green">${formatGems(freeBal)}</strong></span>
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {bot.status !== 'online' ? (
                          <button className="bevel-gold" style={{ height: 28, padding: '0 10px', fontSize: 11 }} onClick={() => botToggle(bot.id, 'start')}>
                            START
                          </button>
                        ) : (
                          <button className="bevel" style={{ height: 28, padding: '0 10px', fontSize: 11 }} onClick={() => botToggle(bot.id, 'stop')}>
                            STOP
                          </button>
                        )}
                        <button className="bevel-light" style={{ height: 28, padding: '0 10px', fontSize: 11 }} onClick={() => botToggle(bot.id, 'pause')}>
                          {bot.paused ? 'RESUME' : 'PAUSE'}
                        </button>
                        <button className="bevel" style={{ height: 28, padding: '0 10px', fontSize: 11 }} onClick={() => botToggle(bot.id, 'sleep')}>
                          SLEEP 1H
                        </button>
                        <button
                          className={activeConsoleBotId === bot.id ? 'bevel-purple' : 'bevel'}
                          style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                          onClick={() => setActiveConsoleBotId(activeConsoleBotId === bot.id ? null : bot.id)}
                        >
                          CONSOLE
                        </button>
                        <button
                          onClick={() => deleteHugoBot(bot.id)}
                          style={{ marginLeft: 'auto', height: 28, padding: '0 10px', borderRadius: 3, border: 'none', background: '#E2564D', color: '#fff', fontSize: 10, fontWeight: 800, cursor: 'pointer' }}
                        >
                          DEL
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Interactive Bot Console */}
              {consoleBot && (
                <div style={{ padding: 16, borderRadius: 10, background: '#161230', border: '1px solid #6653B8', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong className="gold">LIVE BOT CONSOLE · {consoleBot.username} ({consoleBot.server.toUpperCase()})</strong>
                    <button className="bevel" style={{ height: 26, padding: '0 10px', fontSize: 11 }} onClick={() => setActiveConsoleBotId(null)}>
                      CLOSE
                    </button>
                  </div>
                  <div style={{ height: 170, overflowY: 'auto', background: '#0E0B20', padding: 10, borderRadius: 6, fontFamily: 'monospace', fontSize: 12, color: '#C6BFEF', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {(consoleBot.logs || []).map((line: string, idx: number) => (
                      <div key={idx}>{line}</div>
                    ))}
                  </div>
                  <form onSubmit={botSendChat} style={{ display: 'flex', gap: 8 }}>
                    <input
                      value={consoleCmd}
                      onChange={(e) => setConsoleCmd(e.target.value)}
                      placeholder="Send command or chat (e.g. /bal or /pay Steve 50000)..."
                      style={{ flex: 1, height: 36, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontFamily: 'monospace', fontSize: 13 }}
                    />
                    <button type="submit" className="bevel-gold" style={{ height: 36, padding: '0 18px', fontSize: 12 }}>
                      SEND
                    </button>
                  </form>
                </div>
              )}

              {/* Manual /pay + Add Bot + Proxies + Payout Limits */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
                {/* Manual Pay Player */}
                <form onSubmit={botManualPay} style={{ padding: 18, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 15, color: '#FCA31E' }}>MANUAL /PAY PLAYER</h3>
                  <select
                    value={payBotId}
                    onChange={(e) => setPayBotId(e.target.value)}
                    style={{ height: 38, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px', fontWeight: 700 }}
                  >
                    {(hbData?.bots || []).map((b: any) => (
                      <option key={b.id} value={b.id}>
                        {b.username} ({b.server.toUpperCase()}) — ${formatGems(b.balance)}
                      </option>
                    ))}
                  </select>
                  <input value={payPlayer} onChange={(e) => setPayPlayer(e.target.value)} placeholder="Minecraft player name" style={{ height: 38, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontWeight: 700 }} required />
                  <input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="In-game $ amount" style={{ height: 38, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontWeight: 700 }} required />
                  <button type="submit" className="bevel-gold" style={{ height: 38, fontSize: 12 }}>
                    SEND /PAY NOW
                  </button>
                  {hbPays.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                      {hbPays.slice(0, 4).map((p: any) => (
                        <div key={p.id} style={{ fontSize: 11, background: '#1D183C', padding: '5px 8px', borderRadius: 4, display: 'flex', justifyContent: 'space-between' }}>
                          <span>{p.botName} → <strong className="white">{p.player}</strong></span>
                          <span className="green">${formatGems(p.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </form>

                {/* Add Bot + Payout Settings */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <form onSubmit={addHugoBot} style={{ padding: 18, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>ADD MINECRAFT BOT</h3>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input value={newBotEmail} onChange={(e) => setNewBotEmail(e.target.value)} placeholder="Bot account / email" style={{ flex: 1, height: 36, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px' }} required />
                      <select value={newBotServer} onChange={(e) => setNewBotServer(e.target.value as any)} style={{ height: 36, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px', fontWeight: 700 }}>
                        <option value="hugosmp">HugoSMP</option>
                      </select>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#ADA3EF' }}>
                      <input type="checkbox" checked={newBotBackup} onChange={(e) => setNewBotBackup(e.target.checked)} />
                      Reserve as backup bot (starts stopped)
                    </label>
                    <button type="submit" className="bevel-purple" style={{ height: 36, fontSize: 12 }}>
                      ADD BOT TO FLEET
                    </button>
                  </form>

                  <div style={{ padding: 18, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>PAYOUT LIMITS &amp; TOP-UP ACCOUNTS</h3>
                    <div>
                      <p style={{ fontSize: 10, color: '#ADA3EF', marginBottom: 4 }}>MAX /PAY HUGOSMP</p>
                      <input type="number" value={maxPayHugo} onChange={(e) => setMaxPayHugo(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 8px' }} />
                    </div>
                    <input value={topUpInput} onChange={(e) => setTopUpInput(e.target.value)} placeholder="Top-up accounts (comma-separated)" style={{ height: 34, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px', fontSize: 12 }} />
                    <button className="bevel-gold" style={{ height: 34, fontSize: 12 }} onClick={saveHugoBotSettings}>
                      SAVE BOT SETTINGS
                    </button>
                  </div>
                </div>

                {/* SOCKS5 Proxies */}
                <div style={{ padding: 18, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 15 }}>SOCKS5 PROXIES ({(hbData?.proxies || []).length})</h3>
                  <textarea
                    value={proxyText}
                    onChange={(e) => setProxyText(e.target.value)}
                    placeholder="host:port:user:pass (one per line)"
                    rows={3}
                    style={{ width: '100%', borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: 8, fontFamily: 'monospace', fontSize: 12 }}
                  />
                  <button className="bevel-purple" style={{ height: 34, fontSize: 12 }} onClick={addProxies}>
                    ADD PROXIES
                  </button>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                    {(hbData?.proxies || []).map((px: any) => (
                      <div key={px.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, background: '#1D183C', padding: '6px 8px', borderRadius: 4 }}>
                        <span style={{ fontFamily: 'monospace', flex: 1 }}>{px.host}:{px.port}</span>
                        {proxyPings[px.id] && <span className="green">{proxyPings[px.id]}</span>}
                        <button className="bevel-light" style={{ height: 22, padding: '0 7px', fontSize: 10 }} onClick={() => testProxy(px.id)}>
                          TEST
                        </button>
                        <button onClick={() => deleteProxy(px.id)} style={{ height: 22, padding: '0 7px', borderRadius: 3, border: 'none', background: '#E2564D', color: '#fff', fontSize: 10, fontWeight: 800, cursor: 'pointer' }}>
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 3. MINECRAFT CASHIER & GEM GIFT CARDS (100% Crypto-Free) */}
          {tab === 'cashier' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ padding: 18, borderRadius: 10, background: 'rgba(90,84,153,0.22)', border: '1px solid #4B4584' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 17, color: '#FCA31E' }}>MINECRAFT SERVER BRIDGES</h2>
                  <span style={{ fontSize: 12, fontFamily: 'monospace', background: '#1A1635', padding: '5px 10px', borderRadius: 4, color: '#59E878' }}>
                    MC Bridge Key: {data.mcBridgeConfigured ? 'CONFIGURED (ENV)' : 'NOT SET'}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
                  {data.minecraftServers.map((s: any) => (
                    <div key={s.id} style={{ padding: 14, borderRadius: 8, background: '#1D183C', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <img src={s.icon} height={32} alt="" />
                        <strong style={{ fontSize: 16 }}>{s.name}</strong>
                        <button
                          onClick={() => updateServer({ ...s, botOnline: !s.botOnline })}
                          style={{
                            marginLeft: 'auto',
                            padding: '4px 10px',
                            borderRadius: 4,
                            border: 'none',
                            cursor: 'pointer',
                            fontWeight: 800,
                            fontSize: 11,
                            background: s.botOnline ? '#59E878' : '#E2564D',
                            color: s.botOnline ? '#12381F' : '#fff',
                          }}
                        >
                          {s.botOnline ? 'BOT ONLINE' : 'BOT OFFLINE'}
                        </button>
                      </div>
                      <p style={{ fontSize: 12, color: '#ADA3EF' }}>
                        IP: <strong className="white">{s.serverIp}</strong> · Bank Bot: <strong className="white">{s.botName}</strong>
                      </p>
                      <p style={{ fontSize: 12, color: '#ADA3EF' }}>
                        Rate: <strong className="gold">{formatGems(s.moneyPerMillionGems)} {s.currencyLabel} = 1,000,000 Gems</strong>
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Minecraft Gem Gift Cards Batch Generator */}
              <div style={{ padding: 18, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 17 }}>MINECRAFT GEM GIFT CARDS GENERATOR</h2>
                  <span style={{ fontSize: 11, color: '#ADA3EF' }}>Redeemable in Free Coins &amp; Deposit page (0% real money)</span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {GIFT_PRESETS.map((amt) => (
                    <button
                      key={amt}
                      className={gcAmount === amt ? 'bevel-gold' : 'bevel'}
                      style={{ height: 34, padding: '0 12px', fontSize: 12 }}
                      onClick={() => setGcAmount(amt)}
                    >
                      {formatGems(amt)} GEMS
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={gcQty}
                    onChange={(e) => setGcQty(e.target.value)}
                    style={{ width: 80, height: 34, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px', fontWeight: 700 }}
                    title="Quantity"
                  />
                  <button className="bevel-purple" style={{ height: 34, padding: '0 16px', fontSize: 12 }} onClick={createGiftCards}>
                    GENERATE {gcQty} CARDS
                  </button>
                </div>

                {lastCreatedCodes.length > 0 && (
                  <div style={{ padding: 12, borderRadius: 6, background: '#161230', border: '1px dashed #FCA31E', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong className="gold" style={{ fontSize: 12 }}>GENERATED CODES ({formatGems(gcAmount)} GEMS EACH)</strong>
                      <button
                        className="bevel-light"
                        style={{ marginLeft: 'auto', height: 26, padding: '0 10px', fontSize: 11 }}
                        onClick={() => {
                          navigator.clipboard?.writeText(lastCreatedCodes.join('\n'));
                          toast('Copied all generated codes!', 'info');
                        }}
                      >
                        COPY ALL
                      </button>
                      <button className="bevel-gold" style={{ height: 26, padding: '0 10px', fontSize: 11 }} onClick={downloadGiftCardsTxt}>
                        DOWNLOAD .TXT
                      </button>
                    </div>
                    <pre style={{ margin: 0, fontSize: 12, color: '#59E878', fontFamily: 'monospace', maxHeight: 130, overflowY: 'auto' }}>
                      {lastCreatedCodes.join('\n')}
                    </pre>
                  </div>
                )}

                {(data.giftCards || []).length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                    {(data.giftCards || []).slice(0, 12).map((gc: any) => (
                      <div key={gc.code} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, background: '#1D183C', padding: '6px 10px', borderRadius: 4 }}>
                        <span style={{ fontFamily: 'monospace', color: gc.redeemedBy ? '#7771A6' : '#FCA31E', textDecoration: gc.redeemedBy ? 'line-through' : undefined }}>{gc.code}</span>
                        <span>{formatGems(gc.amount)} · {gc.redeemedBy ? `Used (${gc.redeemedBy})` : 'Active'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Pending & Historical MC Withdrawals Queue */}
              <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid #3A336D' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '130px 110px 140px 130px 1fr', padding: '12px 16px', background: '#262147', fontSize: 12, fontWeight: 700, color: '#ADA3EF' }}>
                  <span>MINECRAFT USER</span>
                  <span>SERVER</span>
                  <span>IN-GAME AMOUNT</span>
                  <span>STATUS</span>
                  <span style={{ textAlign: 'right' }}>ACTIONS</span>
                </div>
                {data.withdrawals.map((w: any, i: number) => (
                  <div
                    key={w.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '130px 110px 140px 130px 1fr',
                      padding: '12px 16px',
                      alignItems: 'center',
                      background: i % 2 === 0 ? 'rgba(90,84,153,0.28)' : 'rgba(90,84,153,0.14)',
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    <span>{w.mcUsername}</span>
                    <span>{w.method}</span>
                    <span className="gold">{formatGems(w.mcAmount)} $</span>
                    <span style={{ color: w.status === 'completed' ? '#59E878' : w.status === 'declined' || w.status === 'cancelled' ? '#FF5141' : '#FCA31E' }}>
                      {w.status.toUpperCase()}
                    </span>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      {w.status === 'pending' && (
                        <>
                          <button className="bevel-purple" style={{ height: 28, padding: '0 10px', fontSize: 11 }} onClick={() => withdrawAction(w.id, 'queue_bot')}>
                            SEND TO BOT
                          </button>
                          <button style={{ height: 28, padding: '0 10px', fontSize: 11, borderRadius: 3, border: 'none', background: '#59E878', color: '#143820', fontWeight: 800, cursor: 'pointer' }} onClick={() => withdrawAction(w.id, 'approve')}>
                            MARK SENT
                          </button>
                          <button style={{ height: 28, padding: '0 10px', fontSize: 11, borderRadius: 3, border: 'none', background: '#E2564D', color: '#fff', fontWeight: 800, cursor: 'pointer' }} onClick={() => withdrawAction(w.id, 'decline')}>
                            REFUND
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. USERS & AFFILIATES MANAGER */}
          {tab === 'users' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ borderRadius: 8, overflowX: 'auto', border: '1px solid #3A336D' }}>
                <div style={{ minWidth: 820 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '150px 110px 130px 120px 1fr', padding: '12px 16px', background: '#262147', fontSize: 12, fontWeight: 700, color: '#ADA3EF' }}>
                    <span>USERNAME</span>
                    <span>ROLE</span>
                    <span>BALANCE</span>
                    <span>WAGERED</span>
                    <span style={{ textAlign: 'right' }}>MODERATION &amp; BALANCE</span>
                  </div>
                  {data.users.map((u: any, i: number) => (
                    <div
                      key={u.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '150px 110px 130px 120px 1fr',
                        padding: '12px 16px',
                        alignItems: 'center',
                        background: i % 2 === 0 ? 'rgba(90,84,153,0.28)' : 'rgba(90,84,153,0.14)',
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                    >
                      <span>
                        {u.username}
                        {u.banned && <span style={{ marginLeft: 6, fontSize: 9, color: '#FF5141' }}>[BANNED]</span>}
                        {u.muted && <span style={{ marginLeft: 6, fontSize: 9, color: '#FCA31E' }}>[MUTED]</span>}
                      </span>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 'fit-content',
                          height: 24,
                          padding: '0 8px',
                          borderRadius: 4,
                          background: u.role === 'OWNER' ? 'rgba(252,163,30,0.22)' : 'rgba(134,111,234,0.2)',
                          color: u.role === 'OWNER' ? '#FCA31E' : '#C3B9FF',
                          fontWeight: 800,
                          fontSize: 10,
                        }}
                      >
                        {u.role === 'OWNER' ? 'OWNER' : u.isGuest ? 'GUEST' : 'USER'}
                      </span>
                      <span>{formatGems(u.balance)}</span>
                      <span style={{ color: '#ADA3EF' }}>{formatGems(u.wagered)}</span>
                      <div style={{ display: 'flex', gap: 5, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        <button className="bevel-gold" style={{ height: 26, padding: '0 8px', fontSize: 10 }} onClick={() => updateUserRecord(u, { balance: u.balance + 1_000_000 }, `+1M Gems to ${u.username}`)}>
                          +1M
                        </button>
                        <button className="bevel-light" style={{ height: 26, padding: '0 8px', fontSize: 10 }} onClick={() => updateUserRecord(u, { balance: Math.max(0, u.balance - 500_000) }, `-500K Gems from ${u.username}`)}>
                          -500K
                        </button>
                        <button className="bevel" style={{ height: 26, padding: '0 8px', fontSize: 10 }} onClick={() => updateUserRecord(u, { muted: !u.muted }, `${u.muted ? 'Unmuted' : 'Muted'} ${u.username}`)}>
                          {u.muted ? 'UNMUTE' : 'MUTE'}
                        </button>
                        <button
                          onClick={() => updateUserRecord(u, { banned: !u.banned, banReason: 'Staff action' }, `${u.banned ? 'Unbanned' : 'Banned'} ${u.username}`)}
                          style={{ height: 26, padding: '0 8px', borderRadius: 3, border: 'none', background: u.banned ? '#59E878' : '#E2564D', color: u.banned ? '#143820' : '#fff', fontSize: 10, fontWeight: 800, cursor: 'pointer' }}
                        >
                          {u.banned ? 'UNBAN' : 'BAN'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Affiliates Sub-Table */}
              {affiliates.length > 0 && (
                <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid #3A336D' }}>
                  <div style={{ padding: '10px 16px', background: '#1E1A3A', fontSize: 13, fontWeight: 800, color: '#FCA31E' }}>
                    AFFILIATES OVERVIEW
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '150px 120px 90px 140px 140px 1fr', padding: '10px 16px', background: '#262147', fontSize: 11, fontWeight: 700, color: '#ADA3EF' }}>
                    <span>PLAYER</span>
                    <span>CODE</span>
                    <span>REFS</span>
                    <span>REF WAGERED</span>
                    <span>EARNINGS</span>
                    <span style={{ textAlign: 'right' }}>LOCK</span>
                  </div>
                  {affiliates.map((a: any, i: number) => (
                    <div key={a.id} style={{ display: 'grid', gridTemplateColumns: '150px 120px 90px 140px 140px 1fr', padding: '10px 16px', alignItems: 'center', background: i % 2 === 0 ? 'rgba(90,84,153,0.22)' : 'rgba(90,84,153,0.1)', fontSize: 12, fontWeight: 700 }}>
                      <span>{a.username}</span>
                      <span className="gold">{a.code}</span>
                      <span>{a.referrals}</span>
                      <span>{formatGems(a.referredWagered)}</span>
                      <span className="green">{formatGems(a.totalEarnings)}</span>
                      <div style={{ textAlign: 'right' }}>
                        <button
                          className={a.locked ? 'bevel-gold' : 'bevel'}
                          style={{ height: 24, padding: '0 10px', fontSize: 10 }}
                          onClick={() => updateUserRecord(a, { affiliateLocked: !a.locked }, `${a.locked ? 'Unlocked' : 'Locked'} affiliate for ${a.username}`)}
                        >
                          {a.locked ? 'UNLOCK' : 'LOCK'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 5. FEATURE TOGGLES & DEPOSIT BONUS */}
          {tab === 'features' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ padding: 18, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 15 }}>GLOBAL MINECRAFT DEPOSIT BONUS (%)</h3>
                  <p style={{ fontSize: 12, color: '#ADA3EF', marginTop: 2 }}>Extra Gems granted automatically on HugoSMP `/pay` deposits</p>
                </div>
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={depositBonusPct}
                    onChange={(e) => setDepositBonusPct(e.target.value)}
                    style={{ width: 90, height: 38, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px', fontWeight: 800, textAlign: 'center' }}
                  />
                  <button className="bevel-gold" style={{ height: 38, padding: '0 18px', fontSize: 12 }} onClick={saveDepositBonus}>
                    UPDATE BONUS
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
                {Object.entries(data.features || {}).map(([key, enabled]) => (
                  <div key={key} style={{ padding: '12px 14px', borderRadius: 8, background: '#262147', border: '1px solid #3E3771', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 800 }}>{FEATURE_LABELS[key] || key}</span>
                    <button
                      onClick={() => toggleFeature(key, !enabled)}
                      style={{
                        height: 26,
                        padding: '0 10px',
                        borderRadius: 4,
                        border: 'none',
                        cursor: 'pointer',
                        fontWeight: 800,
                        fontSize: 10,
                        background: enabled ? '#59E878' : '#E2564D',
                        color: enabled ? '#12381F' : '#fff',
                      }}
                    >
                      {enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 6. CHAT WORD FILTER */}
          {tab === 'filter' && (
            <div style={{ padding: 20, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>CHAT WORD FILTER ({(data.filterPhrases || []).length})</h2>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <form onSubmit={addPhrase} style={{ flex: 2, minWidth: 260, display: 'flex', gap: 8 }}>
                  <input
                    value={phraseInput}
                    onChange={(e) => setPhraseInput(e.target.value)}
                    placeholder="Add blocked word or URL phrase..."
                    style={{ flex: 1, height: 38, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontWeight: 700 }}
                  />
                  <button type="submit" className="bevel-gold" style={{ height: 38, padding: '0 18px', fontSize: 12 }}>
                    ADD PHRASE
                  </button>
                </form>
                <input
                  value={phraseSearch}
                  onChange={(e) => setPhraseSearch(e.target.value)}
                  placeholder="Search phrases..."
                  style={{ flex: 1, minWidth: 180, height: 38, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px' }}
                />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {filteredPhrases.map((p: any) => (
                  <div key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 5, background: '#1D183C', border: '1px solid #423B78', fontSize: 12, fontWeight: 700 }}>
                    <span>{p.phrase}</span>
                    <button
                      onClick={() => removePhrase(p.id)}
                      style={{ background: '#E2564D', border: 'none', borderRadius: 3, color: '#fff', width: 18, height: 18, fontSize: 11, fontWeight: 800, cursor: 'pointer', lineHeight: 1 }}
                    >
                      ×
                    </button>
                  </div>
                ))}
                {filteredPhrases.length === 0 && <p style={{ fontSize: 12, color: '#8A82C0' }}>No matching filter phrases.</p>}
              </div>
            </div>
          )}

          {/* 7. RAIN & PROMO CODES */}
          {tab === 'rain' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
              <div style={{ padding: 20, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>TRIGGER LIVE RAIN IN CHAT</h2>
                <p style={{ fontSize: 12, color: '#ADA3EF' }}>Current Rain Pool: <strong className="gold">{formatGems(data.rain?.pool || 0)} Gems</strong></p>
                <input type="number" value={rainAmt} onChange={(e) => setRainAmt(e.target.value)} style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontWeight: 700 }} />
                <button className="bevel-gold" style={{ height: 40, fontSize: 13 }} onClick={triggerRain}>
                  HOST RAIN NOW (+{formatGems(Number(rainAmt))} GEMS)
                </button>

                <div style={{ borderTop: '1px solid #3E3771', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <p style={{ fontSize: 12, fontWeight: 700, color: '#ADA3EF' }}>ADD GEMS TO NEXT RAIN POT</p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input type="number" value={rainAddAmt} onChange={(e) => setRainAddAmt(e.target.value)} style={{ flex: 1, height: 36, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px', fontWeight: 700 }} />
                    <button className="bevel-purple" style={{ height: 36, padding: '0 14px', fontSize: 12 }} onClick={addToRainPot}>
                      ADD TO POT
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ padding: 20, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>CREATE PROMO CODE</h2>
                <input value={promoCode} onChange={(e) => setPromoCode(e.target.value)} placeholder="CODE (e.g. WEEKEND250K)" style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontWeight: 700 }} />
                <input type="number" value={promoAmt} onChange={(e) => setPromoAmt(e.target.value)} placeholder="Amount in Gems" style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontWeight: 700 }} />
                <button className="bevel-purple" style={{ height: 40, fontSize: 13 }} onClick={createPromo}>
                  CREATE CODE
                </button>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  {(data.promoCodes || []).map((p: any) => (
                    <div key={p.code} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, background: '#1D183C', padding: '6px 10px', borderRadius: 4 }}>
                      <strong className="gold">{p.code}</strong>
                      <span>{formatGems(p.amount)} Gems ({p.uses}/{p.maxUses})</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
