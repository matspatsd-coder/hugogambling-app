import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { dlSfx } from '../utils/dlSfx';
import { DlPvpLobby, DlPvpWaitingRoom } from '../components/DlPvpLobby';
import { LiveBetsTable } from '../components/LiveBetsTable';
import { Character, HeadAvatar, LimbPart, partBox, PIXEL_SKINS, PIXEL_UI } from '../games/pixel/Character';
import '../games/pixel/roulette.css';
import './ExtraGames.css';
import './DlGames.css';

const RR_PATH = '/russian-roulette';
const LIMB_PART: Record<string, string> = {
  head: 'head',
  arm_l: 'armL',
  arm_r: 'armR',
  leg_l: 'legL',
  leg_r: 'legR',
};
const BOT_SKINS = ['bot-scarecrow', 'bot-mummy', 'bot-vampire', 'bot-ghoul'];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
const mulberry = (a: number) => {
  let t = a >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
};

const skinOf = (p: any): string => {
  if (!p) return PIXEL_SKINS.default;
  if (p.skin_key && PIXEL_SKINS[p.skin_key]) return PIXEL_SKINS[p.skin_key];
  if (p.is_bot) {
    const h = hashStr(String(p.username || 'bot'));
    return PIXEL_SKINS[BOT_SKINS[h % BOT_SKINS.length]];
  }
  return PIXEL_SKINS.default;
};

const useElBox = (el: HTMLElement | null) => {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return undefined;
    const on = () =>
      setBox((b) =>
        b.w === el.clientWidth && b.h === el.clientHeight
          ? b
          : { w: el.clientWidth, h: el.clientHeight }
      );
    on();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return box;
};

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const Die: React.FC<{ value: number; rolling?: boolean; state?: 'win' | 'lose' | null; dur?: number }> = ({
  value,
  rolling,
  state,
  dur,
}) => (
  <div
    className={`rr-die ${rolling ? 'rr-die--rolling' : ''} ${state === 'win' ? 'rr-die--win' : state === 'lose' ? 'rr-die--lose' : ''}`}
    style={dur ? ({ '--roll': `${dur}ms` } as React.CSSProperties) : undefined}
  >
    {Array.from({ length: 9 }, (_, i) => (
      <span key={i}>{(PIPS[value] || []).includes(i) ? <i /> : null}</span>
    ))}
  </div>
);

const CHAMBERS = [0, 1, 2, 3, 4, 5].map((i) => {
  const a = (i * 60 - 90) * (Math.PI / 180);
  return { i, x: Math.cos(a) * 31, y: Math.sin(a) * 31 };
});

const CylinderDial: React.FC<{
  fired: number;
  bullet?: number | null;
  hitAt?: number | null;
  size?: number;
}> = ({ fired, bullet = null, hitAt = null, size = 86 }) => {
  const rot = -fired * 60;
  return (
    <div className="rr-dial" style={{ width: size, height: size }}>
      <svg viewBox="-60 -60 120 120" className="rr-dial__layer" aria-hidden="true">
        <circle r="56" fill="#2c2656" stroke="#100c24" strokeWidth="3" />
        <circle r="50" fill="#3a336d" />
      </svg>
      <div className="rr-dial__rot" style={{ transform: `rotate(${rot}deg)` }}>
        <svg viewBox="-60 -60 120 120" className="rr-dial__layer" aria-hidden="true">
          {CHAMBERS.map(({ i, x, y }) => {
            const used = i < fired;
            const isBullet = bullet !== null && i === bullet - 1;
            const isHit = hitAt !== null && i === hitAt - 1;
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                <circle
                  r="13.5"
                  fill={used ? '#15112c' : '#211c44'}
                  stroke={isHit ? '#fca31e' : '#0d0920'}
                  strokeWidth={isHit ? 3 : 2}
                />
                {used && !isHit && (
                  <circle r="9" fill="none" stroke="#6f67a8" strokeWidth="1.5" strokeDasharray="3 3" />
                )}
                {isBullet && (
                  <g>
                    <circle r="9.5" fill={isHit ? '#fca31e' : '#c9a24a'} stroke="#7a5a12" strokeWidth="2" />
                    <circle r="4" fill={isHit ? '#fff3c9' : '#e8cf86'} />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
        {bullet === null &&
          CHAMBERS.filter(({ i }) => i >= fired).map(({ i, x, y }) => (
            <span
              key={i}
              className="rr-dial__q"
              style={{
                left: `${50 + (x * 100) / 120}%`,
                top: `${50 + (y * 100) / 120}%`,
                fontSize: Math.round(size * 0.12),
                transform: `translate(-50%, -50%) rotate(${-rot}deg)`,
              }}
            >
              ?
            </span>
          ))}
      </div>
      <svg viewBox="-60 -60 120 120" className="rr-dial__layer" aria-hidden="true">
        <circle r="9" fill="#1d183b" stroke="#0d0920" strokeWidth="2" />
        <path d="M -7 -60 L 7 -60 L 0 -49 Z" fill="#ff5141" />
      </svg>
    </div>
  );
};

const FlyingLimb: React.FC<{
  x: number;
  y: number;
  w: number;
  h: number;
  p: { t: number; dx: number; peak: number; land: number; bounce: number; r0: number; r1: number; r2: number };
  rest: boolean;
  children: React.ReactNode;
}> = ({ x, y, w, h, p, rest, children }) => (
  <div
    className={`rr-limb ${rest ? 'rr-limb--rest' : ''}`}
    style={
      {
        left: x - w / 2,
        top: y - h / 2,
        width: w,
        height: h,
        '--t': `${p.t}s`,
        '--dx': `${p.dx}px`,
        '--peak': `${p.peak}px`,
        '--land': `${p.land}px`,
        '--bounce': `${p.bounce}px`,
        '--r0': `${p.r0}deg`,
        '--r1': `${p.r1}deg`,
        '--r2': `${p.r2}deg`,
      } as React.CSSProperties
    }
  >
    <div className="rr-limb__x" style={rest ? { transform: `translateX(${p.dx}px)` } : undefined}>
      <div className="rr-limb__y" style={rest ? { transform: `translateY(${p.land}px)` } : undefined}>
        <div className="rr-limb__r" style={rest ? { transform: `rotate(${p.r2}deg)` } : undefined}>
          {children}
        </div>
      </div>
    </div>
  </div>
);

const Gore: React.FC<{
  x: number;
  y: number;
  floorY: number;
  away: number;
  scale: number;
  seed: number;
  rest: boolean;
}> = ({ x, y, floorY, away, scale, seed, rest }) => {
  const r = mulberry(seed);
  const reds = ['#b3141f', '#8c0d16', '#d62839', '#5e0a10', '#ff4d5e'];
  const drops = Array.from({ length: 18 }, () => {
    const dx = away * (14 + r() * 120) * scale + (r() - 0.5) * 30 * scale;
    return {
      dx,
      up: -(16 + r() * 70) * scale,
      dy: floorY - y + (r() * 4 - 1),
      s: Math.round((2.5 + r() * 4.5) * Math.max(0.7, scale)),
      c: reds[Math.floor(r() * reds.length)],
      t: 0.55 + r() * 0.45,
    };
  });
  return (
    <>
      {!rest && (
        <div className="rr-gore" style={{ left: x, top: y }}>
          {drops.map((d, i) => (
            <span
              key={i}
              className="rr-drop"
              style={
                {
                  width: d.s,
                  height: d.s,
                  background: d.c,
                  '--dx': `${d.dx}px`,
                  '--up': `${d.up}px`,
                  '--dy': `${d.dy}px`,
                  '--t': `${d.t}s`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
      {drops
        .filter((_, i) => i % 3 === 0)
        .map((d, i) => (
          <span
            key={`s${i}`}
            className="rr-splat"
            style={
              {
                left: x + d.dx,
                top: floorY + 2,
                width: 10 + d.s * 3,
                '--d': rest ? '0s' : `${d.t * 0.95}s`,
                ...(rest
                  ? { animation: 'none', opacity: 0.9, transform: 'translate(-50%,-50%)' }
                  : {}),
              } as React.CSSProperties
            }
          />
        ))}
    </>
  );
};

interface SceneState {
  fired: number;
  target: number | null;
  dice: { a: number; b: number; rolling: boolean; i: number; dur: number; winner?: number | null } | null;
  poses: [string, string];
  keys: [string, string];
  guns: [string, string];
  bubbles: { id: string; side: number; text: string; warn: boolean }[];
  sweat: { side: number; key: number } | null;
  flash: number;
  shake: number;
  dark: boolean;
  zoom: number | null;
  tracer: { shooter: number; key: number } | null;
  limb: { side: number; part: string; key: string | number; rest: boolean } | null;
  dead: number | null;
  bullet: number | null;
  hitAt: number | null;
  ended: boolean;
  introDone: boolean;
}

const INIT_SCENE: SceneState = {
  fired: 0,
  target: null,
  dice: null,
  poses: ['aim', 'aim'],
  keys: ['a0', 'b0'],
  guns: ['idle', 'idle'],
  bubbles: [],
  sweat: null,
  flash: 0,
  shake: 0,
  dark: false,
  zoom: null,
  tracer: null,
  limb: null,
  dead: null,
  bullet: null,
  hitAt: null,
  ended: false,
  introDone: false,
};

const RouletteMatchView: React.FC<{ gameId: string }> = ({ gameId }) => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, subscribeWs, refreshUser } = useApp();

  const [game, setGame] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const { w: SW, h: SH } = useElBox(stageEl);

  const [scene, setSceneState] = useState<SceneState>(INIT_SCENE);
  const sceneRef = useRef<SceneState>(INIT_SCENE);
  const patch = useCallback((p: Partial<SceneState> | ((s: SceneState) => Partial<SceneState>)) => {
    const upd = typeof p === 'function' ? p(sceneRef.current) : p;
    sceneRef.current = { ...sceneRef.current, ...upd };
    setSceneState(sceneRef.current);
  }, []);

  const seen = useRef<number | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  const [sending, setSending] = useState<string | null>(null);
  const [rematching, setRematching] = useState(false);

  useEffect(() => {
    alive.current = true;
    seen.current = null;
    busy.current = false;
    sceneRef.current = INIT_SCENE;
    setSceneState(INIT_SCENE);
    return () => {
      alive.current = false;
    };
  }, [gameId]);

  const fetchGame = useCallback(() => {
    apiFetch(`/api/dl-pvp/roulette/game/${gameId}`)
      .then((d) => {
        if (alive.current) {
          setGame(d.game);
          setMissing(false);
        }
      })
      .catch(() => {
        if (alive.current) setMissing(true);
      });
  }, [apiFetch, gameId]);

  useEffect(() => {
    fetchGame();
  }, [fetchGame]);

  useEffect(() => {
    return subscribeWs('dl-pvp:update', (msg: any) => {
      if (msg?.kind === 'roulette' && msg?.gameId === gameId) fetchGame();
    });
  }, [subscribeWs, gameId, fetchGame]);

  const me: number | null = game?.you ?? null;
  const isPlayer = me === 0 || me === 1;
  const L = isPlayer ? me : 0;
  const R = 1 - L;
  const sideOf = useCallback((s: number): 'A' | 'B' => (s === L ? 'A' : 'B'), [L]);
  const st = useMemo(() => game?.state || {}, [game?.state]);
  const playing = game?.status === 'playing';
  const finished = game?.status === 'finished';
  const log = useMemo(
    () => (game?.log || []).filter((e: any) => e.t === 'pass' || e.t === 'shot'),
    [game?.log]
  );

  const logRef = useRef<any[]>(log);
  const liveRef = useRef({ finished, playing, st });
  useLayoutEffect(() => {
    logRef.current = log;
    liveRef.current = { finished, playing, st };
  }, [log, finished, playing, st]);

  const seed = hashStr(gameId);
  const px = Math.max(3, Math.min(7.2, SW / 145));
  const floorH = Math.round(Math.max(54, SH * 0.17));
  const floorY = SH - floorH;
  const xOf = (s: number) => (sideOf(s) === 'A' ? 0.21 : 0.79) * SW;
  const topOf = () => floorY - 32 * px;
  const dirOf = useCallback((s: number) => (sideOf(s) === 'A' ? 1 : -1), [sideOf]);

  const bubble = useCallback(
    (side: number, text: string, warn = false) => {
      const id = `${Date.now()}-${Math.random()}`;
      patch((s) => ({ bubbles: [...s.bubbles, { id, side, text, warn }] }));
      setTimeout(() => {
        if (alive.current) patch((s) => ({ bubbles: s.bubbles.filter((b) => b.id !== id) }));
      }, 950);
    },
    [patch]
  );

  const setPose = useCallback(
    (side: number, pose: string) =>
      patch((s) => {
        const poses: [string, string] = [...s.poses] as [string, string];
        const keys: [string, string] = [...s.keys] as [string, string];
        poses[side] = pose;
        keys[side] = `${pose}-${Date.now()}-${Math.random()}`;
        return { poses, keys };
      }),
    [patch]
  );

  const setGun = useCallback(
    (side: number, g: string) =>
      patch((s) => {
        const guns: [string, string] = [...s.guns] as [string, string];
        guns[side] = g;
        return { guns };
      }),
    [patch]
  );

  const intro = useCallback(
    async (dice: number[][], starter: number) => {
      const pairs = Array.isArray(dice) && dice.length ? dice : [[6, 1]];
      const ties = pairs.length > 1;
      patch({ poses: ['idle', 'idle'], guns: ['idle', 'idle'], target: null });
      for (let i = 0; i < pairs.length; i += 1) {
        const [a, b] = pairs[i];
        const last = i === pairs.length - 1;
        const roll = !last ? 420 : ties ? 780 : 1000;
        patch({ dice: { a, b, rolling: true, i, dur: roll } });
        dlSfx.diceRoll(!last ? 0.35 : ties ? 0.65 : 0.9);
        await sleep(roll);
        if (!alive.current) return;
        dlSfx.diceLand();
        patch({ dice: { a, b, rolling: false, i, dur: roll, winner: last ? starter : null } });
        if (!last) {
          await sleep(220);
          continue;
        }
        await sleep(ties ? 360 : 480);
      }
      if (!alive.current) return;
      setPose(0, 'aim');
      setPose(1, 'aim');
      dlSfx.cock();
      await sleep(340);
      patch({ dice: null, introDone: true, target: starter });
      setGun(1 - starter, 'cocked');
    },
    [patch, setPose, setGun]
  );

  const doPass = useCallback(
    async (side: number) => {
      dlSfx.pass();
      bubble(side, 'PASS!', true);
      setPose(side, 'dodge');
      setGun(1 - side, 'idle');
      patch({ target: null });
      await sleep(600);
      if (!alive.current) return;
      setPose(side, 'aim');
      patch({ target: 1 - side });
      setGun(side, 'cocked');
      dlSfx.cock();
    },
    [bubble, setPose, setGun, patch]
  );

  const doShot = useCallback(
    async (ev: any) => {
      const victim = ev.side;
      const shooter = 1 - victim;
      setGun(shooter, 'spin');
      dlSfx.cylinder(0.42);
      patch({ dark: Boolean(ev.hit) });
      await sleep(ev.hit ? 620 : 470);
      if (!alive.current) return;
      if (!ev.hit) {
        setGun(shooter, 'idle');
        setPose(shooter, 'click');
        dlSfx.dryFire();
        setPose(victim, 'flinch');
        bubble(victim, '*click*');
        patch((s) => ({ fired: s.fired + 1, sweat: { side: victim, key: Date.now() } }));
        await sleep(500);
        if (!alive.current) return;
        dlSfx.relief();
        setPose(victim, 'aim');
        setPose(shooter, 'aim');
        await sleep(240);
        patch({ target: shooter });
        setGun(victim, 'cocked');
        dlSfx.cock();
        return;
      }

      setGun(shooter, 'fire');
      setPose(shooter, 'fire');
      dlSfx.gunshot();
      const fallbackLimb = ['head', 'arm_l', 'arm_r', 'leg_l', 'leg_r'][seed % 5];
      const part = LIMB_PART[ev.limb] || LIMB_PART[fallbackLimb];
      patch((s) => ({
        flash: s.flash + 1,
        shake: (s.shake || 0) + 1,
        tracer: { shooter, key: Date.now() },
        target: null,
        hitAt: ev.chamber || s.fired + 1,
        limb: { side: victim, part, key: Date.now(), rest: false },
        zoom: victim,
      }));
      setTimeout(() => dlSfx.limbPop(), 40);
      setPose(victim, 'collapse');
      await sleep(700);
      if (!alive.current) return;
      dlSfx.limbLand(dirOf(victim) * -0.4);
      await sleep(260);
      dlSfx.bodyFall();
      patch({ dark: false });
      await sleep(620);
      if (!alive.current) return;
      patch({ dead: victim, zoom: null });
      setPose(victim, 'dead');
      setPose(shooter, 'victory');
      setGun(shooter, 'idle');
    },
    [setGun, setPose, patch, bubble, seed, dirOf]
  );

  const reconcile = useCallback(() => {
    const live = liveRef.current;
    const s = sceneRef.current;
    if (!live.playing || !s.introDone || s.dead !== null || busy.current) return;
    if (seen.current === null || seen.current < logRef.current.length) return;
    const t = Number(live.st?.turn);
    if (t !== 0 && t !== 1) return;
    const guns: [string, string] = t === 0 ? ['idle', 'cocked'] : ['cocked', 'idle'];
    const fired = Number(live.st?.fired) || 0;
    const posesOk = s.poses[0] === 'aim' && s.poses[1] === 'aim';
    if (s.target === t && s.guns[0] === guns[0] && s.guns[1] === guns[1] && s.fired === fired && posesOk) return;
    patch({
      target: t,
      guns,
      fired,
      ...(posesOk ? {} : { poses: ['aim', 'aim'], keys: [`aim-${Date.now()}`, `aim-${Date.now()}-b`] }),
    });
  }, [patch]);

  const drain = useCallback(async () => {
    if (busy.current || seen.current === null) return;
    busy.current = true;
    try {
      while (alive.current && seen.current < logRef.current.length) {
        const ev = logRef.current[seen.current];
        seen.current += 1;
        if (ev.t === 'pass') await doPass(ev.side);
        else if (ev.t === 'shot') await doShot(ev);
      }
    } finally {
      busy.current = false;
    }
    if (!alive.current) return;
    reconcile();
    patch({});
  }, [doPass, doShot, reconcile, patch]);

  useEffect(() => {
    if (!game || (game.status !== 'playing' && game.status !== 'finished')) return;
    if (seen.current === null) {
      const shots = log.filter((e: any) => e.t === 'shot');
      const last = shots[shots.length - 1];
      if (game.status === 'playing' && log.length === 0) {
        seen.current = 0;
        busy.current = true;
        intro(st.dice, st.starter).finally(() => {
          busy.current = false;
          if (alive.current) void drain();
        });
        return;
      }
      seen.current = log.length;
      const base: Partial<SceneState> = {
        fired: st.fired || 0,
        introDone: true,
        target: game.status === 'playing' ? st.turn : null,
      };
      if (game.status === 'finished' && last?.hit) {
        const part = LIMB_PART[last.limb] || 'head';
        const poses: [string, string] = ['aim', 'aim'];
        poses[last.side] = 'dead';
        poses[1 - last.side] = 'victory';
        patch({
          ...base,
          hitAt: last.chamber,
          dead: last.side,
          poses,
          keys: ['x0', 'x1'],
          limb: { side: last.side, part, key: 'rest', rest: true },
          ended: true,
          bullet: st.bullet_chamber || last.chamber,
        });
      } else {
        const guns: [string, string] = ['idle', 'idle'];
        if (game.status === 'playing') guns[1 - st.turn] = 'cocked';
        patch({ ...base, guns });
      }
      return;
    }
    if (log.length <= seen.current) return;
    void drain();
  }, [game, log, st, intro, drain, patch]);

  useEffect(() => {
    if (!finished || scene.ended || busy.current || seen.current === null || seen.current < log.length) return;
    patch({ ended: true, bullet: game?.state?.bullet_chamber || null });
    const w = game?.result?.winner;
    if (isPlayer) {
      setTimeout(() => {
        if (w === me) {
          dlSfx.win(2);
          dlSfx.coins(10, 0.15);
        } else {
          dlSfx.lose();
        }
        refreshUser();
      }, 150);
    }
  }, [finished, scene.ended, log.length, game, isPlayer, me, patch, refreshUser]);

  const caughtUp = seen.current !== null && seen.current >= log.length;
  const myTurn = isPlayer && playing && st.turn === me && scene.introDone && !busy.current && caughtUp;

  useEffect(() => {
    if (!myTurn) return undefined;
    const remaining = 6 - (st.fired || 0);
    const gap = 420 + remaining * 110;
    const strength = 0.55 + (6 - remaining) * 0.09;
    dlSfx.heartbeat(strength);
    const id = setInterval(() => dlSfx.heartbeat(strength), gap);
    return () => clearInterval(id);
  }, [myTurn, st.fired]);

  if (missing) {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>Match not found</h2>
          <Link to={RR_PATH} className="bevel-gold dlp-wait-btn">
            BACK TO LOBBY
          </Link>
        </div>
      </div>
    );
  }

  if (!game) {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>Loading Russian Roulette…</h2>
        </div>
      </div>
    );
  }

  if (game.status === 'waiting') {
    return (
      <div className="xg-page dlp-page">
        <DlPvpWaitingRoom kind="roulette" routeBase={RR_PATH} title="RUSSIAN ROULETTE" game={game} onRefresh={fetchGame} />
      </div>
    );
  }

  if (game.status === 'cancelled') {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>This match was cancelled. Stakes refunded.</h2>
          <Link to={RR_PATH} className="bevel-gold dlp-wait-btn">
            BACK TO LOBBY
          </Link>
        </div>
      </div>
    );
  }

  const P = [game.players?.[0], game.players?.[1]];
  const anim = busy.current;
  const canAct = myTurn && !anim && !sending;
  const remaining = Math.max(1, 6 - (scene.fired || 0));
  const passes: [number, number] = st.passes || [0, 0];
  const winner = finished ? game.result?.winner : null;
  const iWon = isPlayer && winner === me;

  async function act(move: 'pull' | 'pass') {
    if (!canAct) return;
    setSending(move);
    dlSfx.click();
    try {
      const d = await apiFetch('/api/dl-pvp/roulette/action', {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id, move }),
      });
      if (d?.game) setGame(d.game);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setSending(null);
    }
  }

  async function rematch() {
    if (!user || rematching) return;
    setRematching(true);
    dlSfx.chip();
    try {
      const vsBot = Boolean(P[1 - (me ?? 0)]?.is_bot);
      const d = await apiFetch('/api/dl-pvp/roulette/create', {
        method: 'POST',
        body: JSON.stringify({ amount: game.bet, vsBot }),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      if (d?.game?.game_id) navigate(`${RR_PATH}/${d.game.game_id}`);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setRematching(false);
    }
  }

  const charEl = (s: number) => {
    const p = P[s];
    const hidden = scene.limb && scene.limb.side === s ? [scene.limb.part] : null;
    return (
      <div
        key={s}
        className={`rr-fighter ${scene.target !== null && scene.target !== s ? 'rr-fighter--dim' : ''} ${scene.target === s ? 'rr-fighter--lit' : ''}`}
        style={{ left: xOf(s), bottom: floorH }}
      >
        <Character
          skin={skinOf(p)}
          px={px}
          side={sideOf(s)}
          pose={scene.poses[s]}
          poseKey={scene.keys[s]}
          gun
          gunState={scene.guns[s]}
          hidden={hidden}
        />
      </div>
    );
  };

  const limbEl = () => {
    const lb = scene.limb;
    if (!lb || !SW) return null;
    const s = lb.side;
    const S = sideOf(s);
    const away = S === 'A' ? -1 : 1;
    const box = partBox(lb.part, false);
    const front = S === 'A' ? 'armL' : 'armR';
    const cx = xOf(s);
    const top = topOf();
    let x = cx + (box.x + box.w / 2 - 8) * px;
    let y = top + (box.y + box.h / 2) * px;
    let r0 = 0;
    if (lb.part === front) {
      x = cx + (S === 'A' ? 12 : -12) * px;
      y = top + 9 * px;
      r0 = S === 'A' ? -90 : 90;
    }
    const r = mulberry(seed + 17);
    const sc = px / 7;
    const thick = Math.min(box.w, box.h) * px;
    const landCenter = floorY - thick / 2 - 1;
    let dx = away * (70 + r() * 110) * sc * 1.25;
    const minX = 18 + box.h * px * 0.5;
    const maxX = SW - minX;
    if (x + dx < minX) dx = minX - x;
    if (x + dx > maxX) dx = maxX - x;
    const spin = away * (540 + Math.floor(r() * 3) * 180);
    const r1 = r0 + spin;
    const flat = lb.part === 'head' ? 90 : 180;
    const offset = lb.part === 'head' ? 0 : 90;
    const r2 = Math.round((r1 - offset) / flat) * flat + offset;
    const p = {
      t: 1.15 + r() * 0.2,
      dx,
      peak: -(60 + r() * 60) * sc - 20,
      land: landCenter - y,
      bounce: landCenter - y - (12 + r() * 10) * sc,
      r0,
      r1,
      r2,
    };
    const jointY = lb.part === 'head' ? top + 8 * px : lb.part.startsWith('leg') ? top + 20 * px : top + 9 * px;
    const jointX = lb.part === 'head' ? cx : x;
    return (
      <>
        <Gore x={jointX} y={jointY} floorY={floorY} away={away} scale={sc} seed={seed + 3} rest={lb.rest} />
        <FlyingLimb x={x} y={y} w={box.w * px} h={box.h * px} p={p} rest={lb.rest}>
          <LimbPart skin={skinOf(P[s])} px={px} part={lb.part} side={S} gun={lb.part === front} />
        </FlyingLimb>
      </>
    );
  };

  const tracerEl = () => {
    const t = scene.tracer;
    if (!t || !SW) return null;
    const sh = t.shooter;
    const vi = 1 - sh;
    const dir = dirOf(sh);
    const mx = xOf(sh) + dir * 33 * px;
    const my = topOf() + 3 * px;
    const tx = xOf(vi);
    const ty = topOf() + 12 * px;
    const len = Math.hypot(tx - mx, ty - my);
    const ang = Math.atan2(ty - my, tx - mx) * (180 / Math.PI);
    return (
      <div
        key={t.key}
        className="rr-tracer"
        style={{ left: mx, top: my, width: len, transform: `rotate(${ang}deg)` }}
      />
    );
  };

  const plate = (s: number) => {
    const p = P[s];
    const right = sideOf(s) === 'B';
    const turn = playing && scene.introDone && scene.target === s;
    const won = winner === s && scene.ended;
    return (
      <div className={`rr-plate ${right ? 'rr-plate--right' : ''}`}>
        <div className={`rr-plate-av ${turn ? 'turn' : won ? 'win' : ''}`}>
          <HeadAvatar skin={skinOf(p)} size={36} style={{ borderRadius: 6 }} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="rr-plate-name">
            <span>{p?.username || 'Player'}</span>
            {p?.is_bot && <span className="dl-bot-tag">BOT</span>}
            {me === s && <span className="dl-you-tag">YOU</span>}
          </div>
          <div className="rr-plate-meta">
            <span className={`rr-pass-pill ${(passes[s] || 0) <= 0 ? 'used' : ''}`}>
              PASS ×{passes[s] || 0}
            </span>
            {turn && <span className="rr-facing-tag">FACING BARREL</span>}
          </div>
        </div>
      </div>
    );
  };

  const shakeCls = scene.shake ? `rr-quake-${scene.shake % 2}` : '';
  const dice = scene.dice;

  return (
    <div className="xg-page dlp-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/russian-roulette.svg" width={26} height={26} alt="" />
          <h1>RUSSIAN ROULETTE</h1>
          <span className="xg-rtp-pill">1v1 · 6 CHAMBERS · 1.88x POT</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="xg-chip">
            <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
            POT <strong className="gold">{formatGems(game.payout)}</strong>
          </span>
          <Link to={RR_PATH} className="bevel" style={{ padding: '7px 14px', fontSize: 12, fontWeight: 800 }}>
            ← LOBBY
          </Link>
        </div>
      </div>

      <div ref={setStageEl} className={`rr-stage ${scene.dark ? 'rr-dark' : ''}`}>
        <div className={`rr-world ${shakeCls} ${scene.zoom !== null ? `rr-zoom-${sideOf(scene.zoom)}` : ''}`}>
          <div className="rr-lamp">
            <div className="rr-lamp__cone" />
            <div className="rr-lamp__cord" />
            <div className="rr-lamp__shade" />
            <div className="rr-lamp__bulb" />
          </div>
          <div
            className="rr-floor"
            style={{
              height: floorH,
              backgroundImage: `url("${PIXEL_UI.floor}")`,
              backgroundSize: `${Math.round(px * 7)}px ${Math.round(px * 7)}px`,
            }}
          />
          {SW > 0 && [L, R].map(charEl)}
          {SW > 0 && limbEl()}
          {SW > 0 && tracerEl()}
          {SW > 0 && scene.target !== null && playing && !anim && (
            <div
              className="rr-reticle rr-reticle--live"
              style={{ left: xOf(scene.target), top: topOf() + 11 * px }}
            >
              <i />
              <i />
              <i />
              <i />
            </div>
          )}
          {SW > 0 &&
            scene.sweat &&
            [0, 1].map((k) => (
              <span
                key={`${scene.sweat!.key}-${k}`}
                className="rr-sweat"
                style={
                  {
                    left: xOf(scene.sweat!.side) + (k ? 3.5 : -3.5) * px,
                    top: topOf() + 1.5 * px,
                    '--sx': `${k ? 8 : -8}px`,
                    animationDelay: `${k * 0.08}s`,
                  } as React.CSSProperties
                }
              />
            ))}
          {SW > 0 &&
            scene.bubbles.map((b) => (
              <div
                key={b.id}
                className={`rr-bubble ${b.warn ? 'rr-bubble--warn' : ''}`}
                style={{ left: xOf(b.side), top: topOf() - 10 }}
              >
                {b.text}
              </div>
            ))}
          {dice &&
            SW > 0 &&
            [0, 1].map((s) => {
              const v = s === 0 ? dice.a : dice.b;
              const stt =
                dice.rolling || dice.winner === undefined || dice.winner === null
                  ? null
                  : dice.winner === s
                    ? 'win'
                    : 'lose';
              return (
                <div
                  key={`${dice.i}-${s}`}
                  style={{ position: 'absolute', zIndex: 30, left: xOf(s) - 22, top: topOf() - 74 }}
                >
                  <Die value={v} rolling={dice.rolling} state={stt} dur={dice.dur} />
                </div>
              );
            })}
          {scene.flash > 0 && <div key={`f${scene.flash}`} className="rr-flash" />}
        </div>
        <div className="rr-vignette" />

        <div className="rr-hud-top">
          <div>{plate(L)}</div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <CylinderDial
              fired={scene.fired}
              bullet={scene.ended ? scene.bullet : null}
              hitAt={scene.ended || scene.dead !== null ? scene.hitAt : null}
              size={SW > 640 ? 86 : 64}
            />
          </div>
          <div>{plate(R)}</div>
        </div>

        <div className="rr-center-banner">
          {dice ? (
            <div className="rr-dice-banner">
              {dice.winner !== undefined && dice.winner !== null
                ? `${P[dice.winner]?.username || 'Player'} goes first`
                : dice.rolling
                  ? 'Rolling for first turn…'
                  : 'Tie — rolling again'}
            </div>
          ) : scene.ended && winner !== null ? (
            <div className="rr-end-card">
              {isPlayer ? (
                <>
                  <h2 className={iWon ? 'win' : 'lose'}>{iWon ? 'YOU SURVIVED!' : 'YOU GOT SHOT'}</h2>
                  <div className="rr-end-amt" style={{ color: iWon ? '#59e878' : '#ff6b6b' }}>
                    <img src="/assets/icons/coin.png" width={20} height={20} alt="" />
                    <span>{iWon ? `+${formatGems(game.payout)}` : `-${formatGems(game.bet)}`}</span>
                  </div>
                </>
              ) : (
                <h2 className="win">{P[winner]?.username || 'Winner'} WINS!</h2>
              )}
            </div>
          ) : null}
        </div>

        {playing && scene.introDone && !scene.ended && (
          <div className="rr-risk-pill">
            <span>CHAMBER RISK:</span>
            <strong style={{ color: '#ff8075' }}>1 in {remaining}</strong>
            <span style={{ color: '#ada3ef' }}>
              ({(100 / remaining).toFixed(remaining === 6 ? 1 : 0)}%)
            </span>
          </div>
        )}
      </div>

      <div className="rr-controls-bar">
        {finished && scene.ended ? (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            {isPlayer && user && (
              <button
                type="button"
                className="bevel-gold"
                style={{ padding: '12px 26px', fontSize: 14, fontWeight: 900 }}
                disabled={rematching}
                onClick={() => void rematch()}
              >
                {rematching ? 'STARTING…' : '⚡ PLAY AGAIN'}
              </button>
            )}
            <Link
              to={RR_PATH}
              className="bevel-purple"
              style={{ padding: '12px 24px', fontSize: 14, fontWeight: 900 }}
            >
              BACK TO LOBBY
            </Link>
          </div>
        ) : isPlayer ? (
          <>
            <div style={{ fontSize: 12, fontWeight: 800, color: myTurn ? '#fca31e' : '#ada3ef', letterSpacing: '0.08em' }}>
              {!scene.introDone
                ? 'ROLLING DICE FOR FIRST TURN…'
                : myTurn
                  ? 'YOUR TURN — FACE THE BARREL OR USE YOUR ONE PASS'
                  : `${P[1 - me]?.username || 'Opponent'} IS FACING THE BARREL…`}
            </div>
            <div className="rr-action-row">
              <button
                type="button"
                className="rr-btn-shoot"
                disabled={!canAct}
                onClick={() => void act('pull')}
              >
                <strong>{sending === 'pull' ? 'PULLING…' : '☠ TAKE THE SHOT'}</strong>
                <span>1 in {remaining} chance it fires</span>
              </button>
              <button
                type="button"
                className="rr-btn-pass"
                disabled={!canAct || !(passes[me] > 0)}
                onClick={() => void act('pass')}
              >
                <strong>{sending === 'pass' ? '…' : 'PASS'}</strong>
                <span>{passes[me] > 0 ? 'Once per game' : 'Already used'}</span>
              </button>
            </div>
          </>
        ) : (
          <div style={{ fontSize: 12, fontWeight: 800, color: '#ada3ef', letterSpacing: '0.08em' }}>
            SPECTATING LIVE DUEL
          </div>
        )}
      </div>

      <div className="rr-fair-strip">
        <span>
          SEED HASH: <code>{String(game.server_seed_hash || '').slice(0, 28)}…</code>
          {finished && st.bullet_chamber ? (
            <strong style={{ color: '#fca31e', marginLeft: 10 }}>
              Bullet was in chamber #{st.bullet_chamber}
            </strong>
          ) : null}
        </span>
        <span>
          Stake: <strong className="white">{formatGems(game.bet)}</strong> · Win Pot:{' '}
          <strong className="gold">{formatGems(game.payout)} Gems</strong>
        </span>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};

export const RussianRoulettePage: React.FC = () => {
  const { id } = useParams();
  if (id) return <RouletteMatchView gameId={id} />;
  return (
    <DlPvpLobby
      kind="roulette"
      routeBase={RR_PATH}
      title="RUSSIAN ROULETTE"
      subtitle="1v1 · 6 CHAMBERS · 1 BULLET"
      icon="/assets/icons/russian-roulette.svg"
      rulesHint="Face off with 6 chambers & 1 live round. Take the shot or spend your single Pass — survivor takes 1.88x!"
      previewNode={
        <div className="dlp-preview-art">
          <CylinderDial fired={1} size={78} />
        </div>
      }
    />
  );
};

export default RussianRoulettePage;
