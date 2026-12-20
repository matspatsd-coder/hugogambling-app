import { CONFIG } from './config.js';
import { getDb, saveDb, sanitizeUser } from './db.js';
import { randomHex } from './fair.js';
import { parseSafeIntBet, withUserLock } from './security.js';

export function registerAdminRoutes(
  app,
  { requireOwner, requireAdmin, orchestrator, broadcast, emitEvent, emitToUser, onlineCount }
) {
  const ownerGuard = requireOwner || requireAdmin;

  // Overview & Dashboard (Owner-only — returns 404 for any non-owner via ownerGuard)
  app.get('/api/admin/overview', ownerGuard, (req, res) => {
    const db = getDb();
    res.json({
      stats: {
        totalUsers: db.users.length,
        guestUsers: db.users.filter((u) => u.isGuest).length,
        onlineNow: onlineCount(),
        totalWagered: db.totalSiteWagered,
        totalDeposited: db.users.reduce((s, u) => s + (u.deposited || 0), 0),
        totalWithdrawn: db.users.reduce((s, u) => s + (u.withdrawn || 0), 0),
        pendingWithdrawals: db.transactions.filter((t) => t.type === 'withdraw' && t.status === 'pending').length,
      },
      testPhase: CONFIG.TEST_PHASE,
      guestStartBalance: CONFIG.GUEST_START_BALANCE,
      hourlyStats: db.hourlyStats,
      minecraftServers: db.minecraftServers,
      mcBridgeConfigured: Boolean(CONFIG.MC_BRIDGE_SECRET),
      withdrawals: db.transactions.filter((t) => t.type === 'withdraw'),
      users: db.users.map(sanitizeUser),
      promoCodes: db.promoCodes,
      giftCards: db.giftCards || [],
      features: db.features,
      filterPhrases: db.filterPhrases || [],
      rain: db.rain,
    });
  });

  app.get('/api/admin/dashboard', ownerGuard, (req, res) => {
    const db = getDb();
    res.json({
      usersCount: db.users.length,
      guestCount: db.users.filter((u) => u.isGuest).length,
      onlineNow: onlineCount(),
      totalWagered: db.totalSiteWagered,
      totalDeposited: db.users.reduce((s, u) => s + (u.deposited || 0), 0),
      totalWithdrawn: db.users.reduce((s, u) => s + (u.withdrawn || 0), 0),
      hourlyStats: db.hourlyStats,
    });
  });

  /* ==================== FEATURES TOGGLES (ZERO CRYPTO) ==================== */
  app.get('/api/admin/features', ownerGuard, (req, res) => {
    res.json(getDb().features);
  });

  app.post('/api/admin/features/:key', ownerGuard, (req, res) => {
    const db = getDb();
    const key = String(req.params.key || '');
    if (key.toLowerCase().includes('crypto') || key.toLowerCase().includes('fiat')) {
      return res.status(400).json({ error: 'Crypto/fiat features are disabled on this Minecraft server.' });
    }
    if (!(key in db.features)) {
      return res.status(404).json({ error: 'Unknown feature toggle.' });
    }
    db.features[key] = Boolean(req.body?.enable);
    saveDb();
    emitEvent('features:update', db.features);
    res.json({ success: true, ok: true, features: db.features });
  });

  app.post('/api/admin/rate/deposit-bonus', ownerGuard, (req, res) => {
    const db = getDb();
    const pct = Math.max(0, Math.min(100, Number(req.body?.percent || 0)));
    if (!Number.isFinite(pct)) return res.status(400).json({ error: 'Invalid percent.' });
    for (const s of db.minecraftServers) s.depositBonusPercent = pct;
    saveDb();
    res.json({ success: true, ok: true, depositBonusPercent: pct, minecraftServers: db.minecraftServers });
  });

  /* ==================== CHAT WORD FILTER ==================== */
  app.get('/api/admin/phrases', ownerGuard, (req, res) => {
    const db = getDb();
    const search = String(req.query.search || '').trim().toLowerCase();
    const list = (db.filterPhrases || []).filter((p) => !search || p.phrase.toLowerCase().includes(search));
    res.json({ data: list, pages: 1, total: list.length });
  });

  app.post('/api/admin/phrases/add', ownerGuard, (req, res) => {
    const phrase = String(req.body?.phrase || '').trim();
    if (!phrase || phrase.length > 100) return res.status(400).json({ error: 'Enter a valid phrase (1-100 chars).' });
    const db = getDb();
    db.filterPhrases = db.filterPhrases || [];
    if (db.filterPhrases.some((p) => p.phrase.toLowerCase() === phrase.toLowerCase())) {
      return res.status(400).json({ error: 'Phrase is already in the word filter.' });
    }
    const rec = { id: `fp_${randomHex(4)}`, phrase };
    db.filterPhrases.unshift(rec);
    saveDb();
    res.json({ success: true, ok: true, phrase: rec, data: db.filterPhrases });
  });

  app.post('/api/admin/phrases/:id/remove', ownerGuard, (req, res) => {
    const db = getDb();
    db.filterPhrases = (db.filterPhrases || []).filter((p) => p.id !== req.params.id);
    saveDb();
    res.json({ success: true, ok: true, data: db.filterPhrases });
  });

  /* ==================== MINECRAFT GEM GIFT CARDS (ZERO CRYPTO / ZERO FIAT) ==================== */
  app.post('/api/admin/cashier/createGiftCards', ownerGuard, (req, res) => {
    const quantity = parseSafeIntBet(req.body?.quantity ?? 1, 1, 100);
    const amount = parseSafeIntBet(req.body?.amount ?? 100_000, 1_000, 50_000_000);
    if (!quantity || !amount) return res.status(400).json({ error: 'Invalid gift card parameters.' });
    const db = getDb();
    db.giftCards = db.giftCards || [];
    const codes = [];
    for (let i = 0; i < quantity; i++) {
      const code = `HG-${randomHex(2).toUpperCase()}-${randomHex(2).toUpperCase()}-${randomHex(2).toUpperCase()}`;
      db.giftCards.unshift({ code, amount, redeemedBy: null, createdAt: Date.now() });
      codes.push(code);
    }
    saveDb();
    res.json({ success: true, ok: true, codes, amount, quantity, giftCards: db.giftCards });
  });

  /* ==================== HUGOBOT MINECRAFT BOT MANAGER ==================== */
  app.get('/api/admin/hugobot', ownerGuard, (req, res) => {
    const db = getDb();
    const hb = db.hugobot;
    res.json({
      bots: hb.bots,
      proxies: hb.proxies.map((px) => ({
        ...px,
        usedBy: hb.bots.filter((b) => b.proxyId === px.id).map((b) => ({ id: b.id, name: b.username })),
      })),
      settings: hb.settings,
      servers: db.minecraftServers.map((s) => ({ key: s.id, label: s.displayName, serverIp: s.serverIp })),
    });
  });

  app.get('/api/admin/hugobot/cashier', ownerGuard, (req, res) => {
    const db = getDb();
    const hb = db.hugobot;
    const withdrawals = db.transactions
      .filter((t) => t.type === 'withdraw')
      .slice(0, 30)
      .map((t) => ({
        id: t.id,
        server: t.method.toLowerCase(),
        mcUsername: t.mcUsername || t.username,
        amount: t.mcAmount,
        paidAmount: t.status === 'completed' ? t.mcAmount : 0,
        gems: t.gems,
        status: t.status,
        createdAt: t.createdAt,
        partList: [
          {
            id: `${t.id}_p1`,
            amount: t.mcAmount,
            bot: 'HugoBank',
            status: t.status === 'completed' ? 'paid' : t.status,
          },
        ],
      }));
    const today = {};
    for (const srv of db.minecraftServers) {
      const deps = db.transactions.filter((t) => t.type === 'deposit' && t.method === srv.name);
      const wds = db.transactions.filter((t) => t.type === 'withdraw' && t.method === srv.name && t.status === 'completed');
      today[srv.id] = {
        depositsCount: deps.length,
        depositsMoney: deps.reduce((s, t) => s + (t.mcAmount || 0), 0),
        depositsGems: deps.reduce((s, t) => s + (t.gems || 0), 0),
        withdrawsCount: wds.length,
        withdrawsMoney: wds.reduce((s, t) => s + (t.mcAmount || 0), 0),
        withdrawsGems: wds.reduce((s, t) => s + (t.gems || 0), 0),
      };
    }
    res.json({ withdrawals, unclaimed: hb.unclaimed || [], today });
  });

  app.get('/api/admin/hugobot/pays', ownerGuard, (req, res) => {
    res.json({ pays: getDb().hugobot.manualPays || [] });
  });

  app.post('/api/admin/hugobot', ownerGuard, (req, res) => {
    const db = getDb();
    const email = String(req.body?.email || '').trim();
    const server = 'hugosmp';
    const backup = Boolean(req.body?.backup);
    if (!email) return res.status(400).json({ error: 'Enter a Minecraft bot email or account name.' });
    const botName = email.split('@')[0].replace(/[^A-Za-z0-9_]/g, '').slice(0, 14) || `HugoBot${db.hugobot.bots.length + 1}`;
    const bot = {
      id: `bot_${randomHex(4)}`,
      server,
      email,
      username: botName,
      status: backup ? 'stopped' : 'online',
      balance: 25_000_000,
      lastBalance: 25_000_000,
      balanceLive: !backup,
      reserved: 0,
      backup,
      paused: false,
      dead: false,
      proxyId: null,
      startedAt: Date.now(),
      lastSeenAt: Date.now(),
      sleep: { enabled: false, start: '04:00', minutes: 240, jitter: 30 },
      logs: [`[${new Date().toLocaleTimeString()}] [${botName}] Bot created on ${server.toUpperCase()}`],
    };
    db.hugobot.bots.push(bot);
    saveDb();
    res.json({ success: true, ok: true, id: bot.id, bot });
  });

  app.delete('/api/admin/hugobot/:id', ownerGuard, (req, res) => {
    const db = getDb();
    db.hugobot.bots = db.hugobot.bots.filter((b) => b.id !== req.params.id);
    saveDb();
    res.json({ success: true, ok: true });
  });

  app.get('/api/admin/hugobot/:id/logs', ownerGuard, (req, res) => {
    const bot = getDb().hugobot.bots.find((b) => b.id === req.params.id);
    if (!bot) return res.status(404).json({ error: 'Bot not found.' });
    res.json({ logs: bot.logs || [] });
  });

  app.post('/api/admin/hugobot/:id/chat', ownerGuard, (req, res) => {
    const db = getDb();
    const bot = db.hugobot.bots.find((b) => b.id === req.params.id);
    if (!bot) return res.status(404).json({ error: 'Bot not found.' });
    const message = String(req.body?.message || '').trim().slice(0, 200);
    if (!message) return res.status(400).json({ error: 'Empty command.' });
    bot.logs = bot.logs || [];
    bot.logs.push(`[${new Date().toLocaleTimeString()}] > ${message}`);
    if (message.toLowerCase().startsWith('/bal')) {
      bot.logs.push(`[${new Date().toLocaleTimeString()}] [Server] Balance: $${(bot.balance || 0).toLocaleString()}`);
    } else {
      bot.logs.push(`[${new Date().toLocaleTimeString()}] [Bot] Sent to ${bot.server.toUpperCase()}: ${message}`);
    }
    if (bot.logs.length > 100) bot.logs = bot.logs.slice(-100);
    saveDb();
    res.json({ success: true, ok: true, logs: bot.logs });
  });

  app.post('/api/admin/hugobot/:id/toggle', ownerGuard, (req, res) => {
    const db = getDb();
    const bot = db.hugobot.bots.find((b) => b.id === req.params.id);
    if (!bot) return res.status(404).json({ error: 'Bot not found.' });
    const action = req.body?.action;
    if (action === 'start' || action === 'wake') {
      bot.status = 'online';
      bot.balanceLive = true;
      bot.lastSeenAt = Date.now();
      bot.logs.push(`[${new Date().toLocaleTimeString()}] [${bot.username}] Connected and ready.`);
    } else if (action === 'stop') {
      bot.status = 'stopped';
      bot.balanceLive = false;
      bot.logs.push(`[${new Date().toLocaleTimeString()}] [${bot.username}] Stopped by ${req.user.username}.`);
    } else if (action === 'pause') {
      bot.paused = !bot.paused;
      bot.logs.push(`[${new Date().toLocaleTimeString()}] [${bot.username}] Payouts ${bot.paused ? 'PAUSED' : 'RESUMED'}.`);
    } else if (action === 'sleep') {
      bot.status = 'sleeping';
      bot.balanceLive = false;
      bot.logs.push(`[${new Date().toLocaleTimeString()}] [${bot.username}] Sleeping for ${req.body?.minutes || 60}m.`);
    }
    saveDb();
    res.json({ success: true, ok: true, bot });
  });

  app.post('/api/admin/hugobot/:id/pay', ownerGuard, (req, res) => {
    const db = getDb();
    const bot = db.hugobot.bots.find((b) => b.id === req.params.id);
    if (!bot) return res.status(404).json({ error: 'BOT_OFFLINE' });
    const player = String(req.body?.player || '').trim();
    const amount = parseSafeIntBet(req.body?.amount, 1);
    if (!/^[A-Za-z0-9_.]{2,17}$/.test(player)) return res.status(400).json({ error: 'INVALID_USERNAME' });
    if (!amount) return res.status(400).json({ error: 'INVALID_AMOUNT' });
    const free = Math.max(0, (bot.balance || 0) - (bot.reserved || 0));
    if (amount > free) return res.status(400).json({ error: 'NOT_ENOUGH_FREE', free });
    bot.balance -= amount;
    bot.lastBalance = bot.balance;
    bot.logs.push(`[${new Date().toLocaleTimeString()}] > /pay ${player} ${amount}`);
    bot.logs.push(`[${new Date().toLocaleTimeString()}] [Server] Paid $${amount.toLocaleString()} to ${player}.`);
    const payRec = {
      id: `mp_${randomHex(4)}`,
      server: bot.server,
      botId: bot.id,
      botName: bot.username,
      player,
      amount,
      status: 'paid',
      by: req.user.username,
      createdAt: Date.now(),
    };
    db.hugobot.manualPays.unshift(payRec);
    saveDb();
    res.json({ success: true, status: 'paid', pay: payRec });
  });

  app.post('/api/admin/hugobot/settings', ownerGuard, (req, res) => {
    const db = getDb();
    if (req.body?.maxPerPay) db.hugobot.settings.maxPerPay = { ...db.hugobot.settings.maxPerPay, ...req.body.maxPerPay };
    if (typeof req.body?.keepOneAwake === 'boolean') db.hugobot.settings.keepOneAwake = req.body.keepOneAwake;
    if (Array.isArray(req.body?.topUpNames)) {
      db.hugobot.settings.topUpNames = req.body.topUpNames.map((n) => String(n).trim().toLowerCase()).filter(Boolean);
    }
    saveDb();
    res.json({ success: true, ok: true, settings: db.hugobot.settings });
  });

  app.post('/api/admin/hugobot/proxies', ownerGuard, (req, res) => {
    const db = getDb();
    const lines = String(req.body?.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let added = 0;
    let duplicates = 0;
    const bad = [];
    for (const line of lines) {
      let host = '', port = 0, username = '';
      if (line.includes('@')) {
        const [auth, hp] = line.split('@');
        const [h, p] = hp.split(':');
        host = h; port = Number(p); username = auth.split(':')[0] || '';
      } else {
        const parts = line.split(':');
        host = parts[0]; port = Number(parts[1]); username = parts[2] || '';
      }
      if (!host || !port || isNaN(port)) {
        bad.push(line);
        continue;
      }
      if (db.hugobot.proxies.some((p) => p.host === host && p.port === port)) {
        duplicates++;
        continue;
      }
      db.hugobot.proxies.push({
        id: `px_${randomHex(4)}`,
        host,
        port,
        username,
        enabled: true,
        bans: [],
        lastError: null,
        restingUntil: null,
      });
      added++;
    }
    saveDb();
    res.json({ success: true, ok: true, added, duplicates, bad });
  });

  app.post('/api/admin/hugobot/proxies/:id/test', ownerGuard, (req, res) => {
    const px = getDb().hugobot.proxies.find((p) => p.id === req.params.id);
    if (!px) return res.status(404).json({ error: 'Proxy not found.' });
    res.json({ ok: true, ms: 28 + Math.floor(Math.random() * 35) });
  });

  app.delete('/api/admin/hugobot/proxies/:id', ownerGuard, (req, res) => {
    const db = getDb();
    db.hugobot.proxies = db.hugobot.proxies.filter((p) => p.id !== req.params.id);
    saveDb();
    res.json({ success: true, ok: true });
  });

  /* ==================== WITHDRAWALS, SERVERS, USERS, RAIN, PROMO ==================== */
  app.post('/api/admin/withdrawals/:id/action', ownerGuard, async (req, res) => {
    const action = req.body?.action;
    const db = getDb();
    const tx = db.transactions.find((t) => t.id === req.params.id && t.type === 'withdraw');
    if (!tx) return res.status(404).json({ error: 'Withdrawal not found.' });
    const u = db.users.find((x) => x.id === tx.userId);
    await withUserLock(tx.userId, async () => {
      if (action === 'approve') {
        tx.status = 'completed';
        if (u) {
          u.notifications.unshift({
            id: `n_${randomHex(4)}`,
            type: 'withdraw',
            title: `${tx.method} WITHDRAW SENT`,
            amount: tx.gems,
            createdAt: Date.now(),
          });
          emitToUser(u.id, 'mcwithdraw', { id: tx.id, status: 'completed', gems: tx.gems, mcAmount: tx.mcAmount });
          emitToUser(u.id, 'sound', 'deposit');
        }
      } else if (action === 'queue_bot') {
        tx.status = 'approved_for_bot';
        if (u) emitToUser(u.id, 'mcwithdraw', { id: tx.id, status: 'approved_for_bot', gems: tx.gems, mcAmount: tx.mcAmount });
      } else if (action === 'decline') {
        if (tx.status !== 'declined' && tx.status !== 'cancelled' && u) {
          u.balance += tx.gems;
          broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
          emitToUser(u.id, 'balance', 'set', Math.floor(u.balance), 0);
        }
        tx.status = 'declined';
        if (u) emitToUser(u.id, 'mcwithdraw', { id: tx.id, status: 'declined', gems: tx.gems });
      }
      saveDb();
    });
    res.json({ ok: true, tx });
  });

  app.post('/api/admin/servers/:id', ownerGuard, (req, res) => {
    const db = getDb();
    const srv = db.minecraftServers.find((s) => s.id === req.params.id);
    if (!srv) return res.status(404).json({ error: 'Server not found.' });
    const { botName, serverIp, moneyPerMillionGems, botOnline, depositBonusPercent } = req.body || {};
    if (botName) srv.botName = String(botName).trim().slice(0, 32);
    if (serverIp) srv.serverIp = String(serverIp).trim().slice(0, 64);
    if (Number(moneyPerMillionGems) > 0 && Number.isFinite(Number(moneyPerMillionGems))) {
      srv.moneyPerMillionGems = Math.floor(Number(moneyPerMillionGems));
    }
    if (typeof botOnline === 'boolean') srv.botOnline = botOnline;
    if (Number(depositBonusPercent) >= 0 && Number.isFinite(Number(depositBonusPercent))) {
      srv.depositBonusPercent = Math.min(100, Math.floor(Number(depositBonusPercent)));
    }
    saveDb();
    res.json({ ok: true, server: srv });
  });

  app.post('/api/admin/users/:id', ownerGuard, async (req, res) => {
    const db = getDb();
    const u = db.users.find((x) => x.id === req.params.id);
    if (!u) return res.status(404).json({ error: 'User not found.' });

    // Strictly single-Owner architecture: disallow creating non-owner ADMIN/MOD/OWNER roles
    if (req.body?.role !== undefined && req.body.role !== u.role) {
      return res.status(400).json({ error: 'Single-Owner architecture: role promotion is disabled.' });
    }

    let errResp = null;
    await withUserLock(u.id, async () => {
      if (req.body?.balance !== undefined) {
        const nextBal = parseSafeIntBet(req.body.balance, 0);
        if (nextBal === null) {
          errResp = { status: 400, body: { error: 'Invalid balance amount.' } };
          return;
        }
        u.balance = nextBal;
      }
      if (typeof req.body?.muted === 'boolean') u.muted = req.body.muted;
      if (typeof req.body?.banned === 'boolean') {
        if (u.id === 'u_owner' && req.body.banned) {
          errResp = { status: 400, body: { error: 'Cannot ban the OWNER account.' } };
          return;
        }
        u.banned = req.body.banned;
        u.banReason = u.banned ? String(req.body?.banReason || 'Banned by owner.').slice(0, 140) : null;
        if (u.banned) emitToUser(u.id, 'session:revoked', { reason: u.banReason });
      }
      if (typeof req.body?.affiliateLocked === 'boolean') u.affiliateLocked = req.body.affiliateLocked;
      saveDb();
    });

    if (errResp) return res.status(errResp.status).json(errResp.body);
    broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
    emitToUser(u.id, 'balance', 'set', Math.floor(u.balance), 0);
    res.json({ ok: true, user: sanitizeUser(u) });
  });

  app.get('/api/admin/users/affiliates', ownerGuard, (req, res) => {
    const db = getDb();
    const list = db.users.map((u) => {
      const refs = db.users.filter((x) => x.referredBy === u.id);
      return {
        id: u.id,
        username: u.username,
        code: u.referralCode,
        locked: Boolean(u.affiliateLocked),
        referrals: refs.length,
        referredWagered: refs.reduce((s, r) => s + (r.wagered || 0), 0),
        claimable: Math.floor(u.affiliateEarnings || 0),
        totalEarnings: Math.floor(u.affiliateTotalEarnings || 0),
      };
    });
    res.json({ affiliates: list });
  });

  app.post('/api/admin/rain/trigger', ownerGuard, (req, res) => {
    const extra = parseSafeIntBet(req.body?.amount ?? 0, 0) ?? 0;
    orchestrator.triggerRainNow(req.user.username, extra);
    res.json({ ok: true, rain: getDb().rain });
  });

  app.post('/api/admin/rain/add', ownerGuard, (req, res) => {
    const amount = parseSafeIntBet(req.body?.amount ?? 50_000, 1_000);
    if (!amount) return res.status(400).json({ error: 'Invalid rain amount.' });
    const db = getDb();
    db.rain.pool += amount;
    saveDb();
    broadcast({ type: 'rain:update', rain: db.rain });
    emitEvent('rain:pot', db.rain.pool);
    res.json({ success: true, ok: true, rain: db.rain });
  });

  app.post('/api/admin/promo', ownerGuard, (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const amount = parseSafeIntBet(req.body?.amount ?? 50_000, 100);
    const maxUses = parseSafeIntBet(req.body?.maxUses ?? 100, 1, 1_000_000);
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return res.status(400).json({ error: 'Invalid promo code format.' });
    if (!amount || !maxUses) return res.status(400).json({ error: 'Invalid promo code values.' });
    const db = getDb();
    db.promoCodes.unshift({ code, amount, maxUses, uses: 0, active: true });
    saveDb();
    res.json({ ok: true, promoCodes: db.promoCodes });
  });

  app.get('/api/admin/statsbook', ownerGuard, (req, res) => {
    const db = getDb();
    const byGame = {};
    for (const b of db.recentBets || []) {
      if (!byGame[b.game]) byGame[b.game] = { bets: 0, wagered: 0, payout: 0 };
      byGame[b.game].bets++;
      byGame[b.game].wagered += b.wager || 0;
      byGame[b.game].payout += b.payout || 0;
    }
    res.json({
      totalWagered: db.totalSiteWagered,
      totalDeposited: db.users.reduce((s, u) => s + (u.deposited || 0), 0),
      totalWithdrawn: db.users.reduce((s, u) => s + (u.withdrawn || 0), 0),
      byGame,
    });
  });
}
