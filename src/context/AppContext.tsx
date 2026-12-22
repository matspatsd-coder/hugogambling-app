import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  getMasterVolumePercent,
  setMasterVolumePercent,
  isSfxMuted,
  setSfxMuted,
  playSound,
} from '../utils/sound';
import { formatErrorCode } from '../utils/errorCodes';
import { xpToLevel, levelToXp } from '../utils/format';

export interface McServerConfig {
  id: string;
  name: string;
  displayName: string;
  serverIp: string;
  botName: string;
  icon: string;
  moneyPerMillionGems: number;
  minDepositMoney: number;
  minWithdrawGems: number;
  maxWithdrawGems: number;
  botOnline: boolean;
  depositBonusPercent: number;
  currencyLabel: string;
}

export interface UserData {
  id: string;
  username: string;
  mcUsername: string;
  role: 'USER' | 'MOD' | 'ADMIN' | 'OWNER';
  isGuest?: boolean;
  balance: number;
  xp: number;
  level: number;
  currentLevelXp?: number;
  nextLevelXp?: number;
  levelProgress: number;
  wagered: number;
  dailyWagered: number;
  weeklyWagered: number;
  monthlyWagered?: number;
  deposited: number;
  withdrawn: number;
  anon: boolean;
  muted: boolean;
  banned?: boolean;
  banReason?: string | null;
  discord?: { id: string; username: string; linkedAt: number } | null;
  soundVolume: number;
  clientSeed: string;
  serverSeedHash: string;
  nonce: number;
  previousSeeds: any[];
  referralCode: string;
  referredBy: string | null;
  affiliateEarnings: number;
  affiliateTotalEarnings: number;
  rakeback: {
    instant: number;
    daily: number;
    weekly: number;
    monthly: number;
    lastDaily?: number;
    lastWeekly?: number;
    lastMonthly?: number;
  };
  rakebackDetails?: any;
  claimableRewards?: number;
  notifications: any[];
  devices: any[];
  createdAt: number;
}

export interface RainState {
  pool: number;
  endsAt: number;
  activeClaim: null | { id: string; host: string; amount: number; expiresAt: number };
  claimers: string[];
  history: any[];
}

export interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}

const DEV_ID_STORAGE_KEY = 'hg_dev_id';
let cachedIdentityPromise: Promise<{ devId: string; hwFp: string; fp: string }> | null = null;

function getOrCreatePersistedDevId(): string {
  try {
    const existing = localStorage.getItem(DEV_ID_STORAGE_KEY);
    if (existing && /^[a-f0-9]{16,64}$/i.test(existing)) {
      return existing;
    }
    let generated = '';
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      generated = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } else {
      generated = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`.slice(0, 32);
    }
    localStorage.setItem(DEV_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 18)}`;
  }
}

function getWebGLSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return 'no-webgl';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return `${String(vendor || '')}|${String(renderer || '')}`;
  } catch {
    return 'webgl-blocked';
  }
}

function getCanvasSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no-canvas';
    ctx.textBaseline = 'top';
    ctx.font = '14px Arial, sans-serif';
    ctx.fillStyle = '#1A1635';
    ctx.fillRect(0, 0, 240, 40);
    ctx.fillStyle = '#FCA31E';
    ctx.fillText('HugoGambling-FP-v2', 8, 6);
    ctx.fillStyle = 'rgba(134, 111, 234, 0.85)';
    ctx.font = '12px monospace';
    ctx.fillText('gems:1000000000', 10, 22);
    ctx.beginPath();
    ctx.arc(212, 20, 12, 0, Math.PI * 2);
    ctx.fill();
    return canvas.toDataURL();
  } catch {
    return 'canvas-blocked';
  }
}

function fallbackHexHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

async function sha256HexClient(raw: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fallback below when subtle crypto is unavailable
  }
  return `${fallbackHexHash(raw)}${fallbackHexHash(raw.split('').reverse().join(''))}`.slice(0, 64);
}

export async function getGuestIdentityPayload(): Promise<{ devId: string; hwFp: string; fp: string }> {
  if (cachedIdentityPromise) return cachedIdentityPromise;

  cachedIdentityPromise = (async () => {
    const devId = getOrCreatePersistedDevId();
    const screenDims =
      typeof window !== 'undefined' && window.screen
        ? `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}@${window.devicePixelRatio || 1}`
        : 'unknown-screen';
    let tz = 'UTC';
    try {
      tz = `${Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'}:${new Date().getTimezoneOffset()}`;
    } catch {
      tz = `offset:${new Date().getTimezoneOffset()}`;
    }
    const lang =
      typeof navigator !== 'undefined'
        ? `${navigator.language || 'en'}|${Array.isArray(navigator.languages) ? navigator.languages.join(',') : ''}`
        : 'en';
    const cores = typeof navigator !== 'undefined' ? String(navigator.hardwareConcurrency || 0) : '0';
    const mem = typeof navigator !== 'undefined' ? String((navigator as any).deviceMemory || 0) : '0';
    const platform =
      typeof navigator !== 'undefined'
        ? `${navigator.platform || 'unknown'}|tp:${navigator.maxTouchPoints || 0}|ua:${(navigator.userAgent || '').slice(0, 80)}`
        : 'unknown';
    const canvasSig = getCanvasSignature();
    const webglSig = getWebGLSignature();

    const hwRaw = [screenDims, tz, lang, cores, mem, platform, canvasSig, webglSig].join('||');
    const hwFp = await sha256HexClient(hwRaw);
    const fp = await sha256HexClient(`${hwFp}||${devId}`);
    return { devId, hwFp, fp };
  })();

  return cachedIdentityPromise;
}

export async function getStableDeviceFp(): Promise<string> {
  const id = await getGuestIdentityPayload();
  return id.fp;
}

interface AppContextValue {
  user: UserData | null;
  loading: boolean;
  socket: Socket | null;
  socketConnected: boolean;
  totalSiteWagered: number;
  onlineCount: number;
  minecraftServers: McServerConfig[];
  features: Record<string, any>;
  testPhase: boolean;
  testModeExcludeLeaderboard: boolean;
  rain: RainState;
  recentBets: any[];
  mobileChatOpen: boolean;
  setMobileChatOpen: (v: boolean) => void;
  // Audio controls (persisted in localStorage "sound" & "sfx-muted")
  sfxVolume: number;
  sfxMuted: boolean;
  setSfxVolume: (pct: number) => void;
  toggleSfxMute: () => void;
  // Modals
  authModalOpen: boolean;
  setAuthModalOpen: (v: boolean) => void;
  rewardsModalOpen: boolean;
  setRewardsModalOpen: (v: boolean) => void;
  freeCoinsModalOpen: boolean;
  setFreeCoinsModalOpen: (v: boolean) => void;
  inspectUsername: string | null;
  setInspectUsername: (u: string | null) => void;
  supportOpen: boolean;
  setSupportOpen: (v: boolean) => void;
  // Actions
  apiFetch: <T = any>(url: string, opts?: RequestInit) => Promise<T>;
  toast: (message: string, type?: 'info' | 'success' | 'error') => void;
  setBalanceLocal: (balance: number) => void;
  refreshUser: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  logout: () => Promise<void>;
  subscribeWs: (type: string, handler: (payload: any) => void) => () => void;
  subscribeSocket: (eventName: string, handler: (...args: any[]) => void) => () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);
  const [socketConnected, setSocketConnected] = useState(false);
  const [totalSiteWagered, setTotalSiteWagered] = useState(0);
  const [onlineCount, setOnlineCount] = useState(1);
  const [minecraftServers, setMinecraftServers] = useState<McServerConfig[]>([]);
  const [features, setFeatures] = useState<Record<string, any>>({});
  const [testPhase, setTestPhase] = useState(true);
  const [testModeExcludeLeaderboard, setTestModeExcludeLeaderboard] = useState(true);
  const [rain, setRain] = useState<RainState>({
    pool: 20_000,
    endsAt: Date.now() + 22 * 60_000,
    activeClaim: null,
    claimers: [],
    history: [],
  });
  const [recentBets, setRecentBets] = useState<any[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [sfxVolume, setSfxVolumeState] = useState<number>(() => getMasterVolumePercent());
  const [sfxMuted, setSfxMutedState] = useState<boolean>(() => isSfxMuted());

  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [rewardsModalOpen, setRewardsModalOpen] = useState(false);
  const [freeCoinsModalOpen, setFreeCoinsModalOpen] = useState(false);
  const [inspectUsername, setInspectUsernameState] = useState<string | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);

  const wsListeners = useRef<Map<string, Set<(p: any) => void>>>(new Map());
  const socketRef = useRef<Socket | null>(null);
  const userRef = useRef<UserData | null>(null);
  const guestInitPromiseRef = useRef<Promise<UserData | null> | null>(null);
  const lastSocketIdentityRef = useRef<string | null>(null);
  userRef.current = user;

  const setSfxVolume = useCallback((pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    setMasterVolumePercent(clamped);
    setSfxVolumeState(clamped);
    if (clamped > 0 && isSfxMuted()) {
      setSfxMuted(false);
      setSfxMutedState(false);
    }
  }, []);

  const toggleSfxMute = useCallback(() => {
    const next = !isSfxMuted();
    setSfxMuted(next);
    setSfxMutedState(next);
    if (!next) playSound('click', 0.4);
  }, []);

  const toast = useCallback((message: string, type: 'info' | 'success' | 'error' = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev.slice(-4), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const setInspectUsername = useCallback(
    (u: string | null) => {
      if (u && (u.toLowerCase() === 'anonymous' || u.startsWith('anon_'))) {
        toast('This player has Anonymous Mode enabled.', 'info');
        return;
      }
      setInspectUsernameState(u);
    },
    [toast]
  );

  const apiFetch = useCallback(async <T = any>(url: string, opts: RequestInit = {}): Promise<T> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(opts.headers as Record<string, string>),
    };
    const res = await fetch(url, {
      ...opts,
      credentials: 'include',
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(formatErrorCode(data.message || data.error) || `Request failed (${res.status})`);
    }
    return data as T;
  }, []);

  const ensureGuestSession = useCallback(async (): Promise<UserData | null> => {
    if (guestInitPromiseRef.current) return guestInitPromiseRef.current;
    const p = (async () => {
      try {
        const { devId, hwFp, fp } = await getGuestIdentityPayload();
        const res = await fetch('/api/auth/guest-init', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ devId, hwFp, fp }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.user) {
          setUser(data.user);
          return data.user as UserData;
        }
        return null;
      } catch {
        return null;
      } finally {
        guestInitPromiseRef.current = null;
      }
    })();
    guestInitPromiseRef.current = p;
    return p;
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch('/api/bootstrap');
      if (typeof data.totalSiteWagered === 'number') setTotalSiteWagered(data.totalSiteWagered);
      if (typeof data.onlineCount === 'number') setOnlineCount(data.onlineCount);
      setMinecraftServers(data.minecraftServers || []);
      if (data.features) setFeatures(data.features);

      const resolvedTestPhase =
        data.testPhase !== undefined
          ? Boolean(data.testPhase)
          : Boolean(data.features?.deposits === false || data.features?.testModeExcludeLeaderboard !== false);
      const resolvedExcludeLb =
        data.testModeExcludeLeaderboard !== undefined
          ? Boolean(data.testModeExcludeLeaderboard)
          : Boolean(data.features?.testModeExcludeLeaderboard ?? true);

      setTestPhase(resolvedTestPhase);
      setTestModeExcludeLeaderboard(resolvedExcludeLb);

      if (data.rain) setRain(data.rain);
      if (data.recentBets) setRecentBets(data.recentBets);

      if (data.user) {
        setUser(data.user);
      } else {
        const guest = await ensureGuestSession();
        if (!guest) setUser(null);
      }
    } catch {
      // Fallback: still attempt guest-init if bootstrap failed transiently
      if (!userRef.current) {
        await ensureGuestSession();
      }
    } finally {
      setLoading(false);
    }
  }, [apiFetch, ensureGuestSession]);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch('/api/auth/me');
      if (data?.user) setUser(data.user);
    } catch {
      // ignore
    }
  }, [apiFetch]);

  const setBalanceLocal = useCallback((balance: number) => {
    setUser((prev) => (prev ? { ...prev, balance: Math.floor(balance) } : prev));
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/vault/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
    } catch {
      // ignore network error during logout
    }
    setUser(null);
    toast('Owner session signed out.', 'info');
    await refreshBootstrap();
  }, [refreshBootstrap, toast]);

  const subscribeWs = useCallback((type: string, handler: (payload: any) => void) => {
    if (!wsListeners.current.has(type)) wsListeners.current.set(type, new Set());
    wsListeners.current.get(type)!.add(handler);
    return () => {
      wsListeners.current.get(type)?.delete(handler);
    };
  }, []);

  const subscribeSocket = useCallback((eventName: string, handler: (...args: any[]) => void) => {
    const sock = socketRef.current;
    if (!sock) return () => {};
    sock.on(eventName, handler);
    return () => {
      sock.off(eventName, handler);
    };
  }, []);

  // Auto-bootstrap & seamless 1B-Gems guest auto-login via HttpOnly cookie + stable device FP
  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  // Persistent Socket.IO connection on `/engine.io` using HttpOnly session cookies
  useEffect(() => {
    const socket = io(window.location.origin, {
      path: '/engine.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1500,
    });
    socketRef.current = socket;

    const dispatchBridge = (msg: any) => {
      if (!msg || !msg.type) return;
      if (msg.type === 'online:count') setOnlineCount(msg.count);
      if (msg.type === 'rain:update' && msg.rain) setRain(msg.rain);
      if (msg.type === 'bet:new') {
        if (typeof msg.totalSiteWagered === 'number') setTotalSiteWagered(msg.totalSiteWagered);
        if (msg.rainPool !== undefined) setRain((r) => ({ ...r, pool: msg.rainPool }));
        if (msg.bet) setRecentBets((prev) => [msg.bet, ...prev].slice(0, 50));
      }
      if (msg.type === 'user:balance' && userRef.current && msg.userId === userRef.current.id) {
        setUser((prev) => (prev ? { ...prev, balance: Math.floor(msg.balance) } : prev));
      }
      const handlers = wsListeners.current.get(msg.type);
      if (handlers) handlers.forEach((h) => h(msg));
    };

    socket.on('connect', () => {
      setSocketConnected(true);
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    // Bridge legacy structured messages emitted via `ws:bridge`
    socket.on('ws:bridge', dispatchBridge);

    // Native HugoGambling Socket.IO global events
    socket.on('misc:onlineUsers', (count: number) => setOnlineCount(count));
    socket.on('totalWagered', (total: number) => setTotalSiteWagered(total));
    socket.on('rain', (r: RainState) => r && setRain(r));
    socket.on('rain:pot', (pool: number) => setRain((prev) => ({ ...prev, pool })));
    socket.on('features:update', (f: Record<string, any>) => {
      setFeatures(f);
      if (f && 'testModeExcludeLeaderboard' in f) {
        setTestModeExcludeLeaderboard(Boolean(f.testModeExcludeLeaderboard));
      }
    });
    socket.on('sound', (key: string) => playSound(key, 0.5));
    socket.on('toast', (type: 'info' | 'success' | 'error', msg: string) => toast(msg, type || 'info'));
    socket.on('balance', (mode: string, amount: number, delayMs = 0) => {
      const apply = () =>
        setUser((prev) => {
          if (!prev) return prev;
          const next = mode === 'add' ? prev.balance + amount : amount;
          return { ...prev, balance: Math.floor(next) };
        });
      if (delayMs > 0) setTimeout(apply, delayMs);
      else apply();
    });
    socket.on('xp', (xp: number) => {
      const safeXp = Math.max(0, Math.floor(Number(xp || 0)));
      const lv = xpToLevel(safeXp);
      const currXp = levelToXp(lv);
      const nextXp = lv >= 100 ? levelToXp(100) : levelToXp(lv + 1);
      const prog = lv >= 100 ? 1 : Math.max(0, Math.min(1, (safeXp - currXp) / Math.max(1, nextXp - currXp)));
      setUser((prev) =>
        prev
          ? {
              ...prev,
              xp: safeXp,
              level: lv,
              currentLevelXp: currXp,
              nextLevelXp: nextXp,
              levelProgress: prog,
            }
          : prev
      );
    });
    socket.on('user:stats', (stats: any) => {
      if (!stats) return;
      setUser((prev) => {
        if (!prev) return prev;
        const nextXpVal = typeof stats.xp === 'number' ? stats.xp : prev.xp;
        const lv = typeof stats.level === 'number' ? stats.level : xpToLevel(nextXpVal);
        const currXp = levelToXp(lv);
        const nextXp = lv >= 100 ? levelToXp(100) : levelToXp(lv + 1);
        const prog =
          typeof stats.levelProgress === 'number'
            ? stats.levelProgress
            : lv >= 100
              ? 1
              : Math.max(0, Math.min(1, (nextXpVal - currXp) / Math.max(1, nextXp - currXp)));
        return {
          ...prev,
          xp: nextXpVal,
          level: lv,
          currentLevelXp: currXp,
          nextLevelXp: nextXp,
          levelProgress: prog,
          wagered: typeof stats.wagered === 'number' ? stats.wagered : prev.wagered,
          dailyWagered: typeof stats.dailyWagered === 'number' ? stats.dailyWagered : prev.dailyWagered,
          weeklyWagered: typeof stats.weeklyWagered === 'number' ? stats.weeklyWagered : prev.weeklyWagered,
          monthlyWagered: typeof stats.monthlyWagered === 'number' ? stats.monthlyWagered : prev.monthlyWagered,
          rakeback: stats.rakeback || prev.rakeback,
          rakebackDetails: stats.rakebackDetails || prev.rakebackDetails,
          claimableRewards:
            typeof stats.claimableRewards === 'number' ? stats.claimableRewards : prev.claimableRewards,
        };
      });
    });
    socket.on('level:up', (info: any) => {
      if (!info?.level) return;
      playSound('win', 0.8);
      toast(
        `LEVEL UP! You reached Level ${info.level} (+${info.vipBoostPct ?? ((info.level - 1) * 0.5).toFixed(1)}% VIP Rakeback)!`,
        'success'
      );
    });
    socket.on('notifications', (notifs: any[]) => {
      setUser((prev) => (prev ? { ...prev, notifications: notifs } : prev));
    });
    socket.on('coinflip:own:started', (cf: any) => {
      toast(`Your ${Math.floor(cf?.amount || 0).toLocaleString()} Gem Coinflip has started!`, 'info');
      playSound('tick', 0.6);
    });
    socket.on('mcwithdraw', (info: any) => {
      if (info?.status === 'completed') {
        toast(`Minecraft withdrawal of ${Math.floor(info.gems || 0).toLocaleString()} Gems paid in-game!`, 'success');
      } else if (info?.status === 'declined') {
        toast(`Withdrawal declined — Gems refunded to your balance.`, 'error');
      }
    });
    socket.on('session:revoked', (info: any) => {
      toast(info?.reason ? `Session revoked: ${info.reason}` : 'Your session was revoked.', 'error');
      setUser(null);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [toast]);

  // Reconnect Socket.IO whenever session identity switches (new guest cookie, owner vault login, or owner logout)
  useEffect(() => {
    const identity = user ? `${user.id}:${user.role}` : null;
    if (identity && lastSocketIdentityRef.current !== identity) {
      lastSocketIdentityRef.current = identity;
      const sock = socketRef.current;
      if (sock) {
        sock.disconnect();
        sock.connect();
      }
    } else if (!identity) {
      lastSocketIdentityRef.current = null;
    }
  }, [user?.id, user?.role]);

  return (
    <AppContext.Provider
      value={{
        user,
        loading,
        socket: socketRef.current,
        socketConnected,
        totalSiteWagered,
        onlineCount,
        minecraftServers,
        features,
        testPhase,
        testModeExcludeLeaderboard,
        rain,
        recentBets,
        mobileChatOpen,
        setMobileChatOpen,
        sfxVolume,
        sfxMuted,
        setSfxVolume,
        toggleSfxMute,
        authModalOpen,
        setAuthModalOpen,
        rewardsModalOpen,
        setRewardsModalOpen,
        freeCoinsModalOpen,
        setFreeCoinsModalOpen,
        inspectUsername,
        setInspectUsername,
        supportOpen,
        setSupportOpen,
        apiFetch,
        toast,
        setBalanceLocal,
        refreshUser,
        refreshBootstrap,
        logout,
        subscribeWs,
        subscribeSocket,
      }}
    >
      {children}
      <div className="hr-toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`hr-toast ${t.type}`}>
            <span className="hr-toast-dot" />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
