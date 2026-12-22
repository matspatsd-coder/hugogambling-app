import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { dlSfx } from '../utils/dlSfx';
import { Avatar } from '../components/Avatar';
import { DlPvpLobby, DlPvpWaitingRoom } from '../components/DlPvpLobby';
import { LiveBetsTable } from '../components/LiveBetsTable';
import {
  fromE4,
  legalFirst,
  makeGeo,
  makeView,
  nearestValid,
  placeOk,
  pocketAlong,
  PoolView,
  toE4,
  traceAim,
} from '../games/pool/geom';
import { ballAt, decodeShot, DecodedShot, integrateSpin, qInit, Quat } from '../games/pool/playback';
import { ballCss, BallRenderer, buildTable, drawCue, line, ring, tableRect } from '../games/pool/render';
import '../games/pixel/roulette.css';
import '../games/pool/pool.css';
import './ExtraGames.css';
import './DlGames.css';

const POOL_PATH = '/pool';
const MAX_DPR = 2.5;
const DROP_MS = 300;
const STRIKE_MS = 110;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const reasonText = (reason: string | undefined, w: string, l: string) =>
  ({
    eight_potted: `${w} potted the 8-ball!`,
    eight_early: `${l} potted the 8-ball too early`,
    eight_foul: `${l} fouled on the 8-ball`,
    eight_wrong_pocket: `${l} potted the 8 in the wrong pocket`,
    shot_limit: 'Shot limit reached — fewer balls left wins',
    shot_limit_coin: 'Shot limit reached — tiebreaker',
  }[reason || ''] || '');

const FOUL: Record<string, string> = {
  scratch: 'Scratch!',
  no_hit: 'No ball hit',
  wrong_ball: 'Wrong ball hit first',
  no_rail: 'No rail after contact',
  bad_break: 'Illegal break',
};

const POCKET_NAME = ['bottom-left', 'bottom-middle', 'bottom-right', 'top-left', 'top-middle', 'top-right'];
const POCKET_NAME_PORTRAIT = ['bottom-left', 'left-middle', 'top-left', 'bottom-right', 'right-middle', 'top-right'];

const MiniBall: React.FC<{ n: number; gone?: boolean; size?: number }> = ({ n, gone = false, size = 16 }) => {
  const c = ballCss(n);
  const stripe = n >= 9;
  const style: React.CSSProperties = {
    width: size,
    height: size,
    fontSize: size * 0.52,
    background: stripe ? `linear-gradient(180deg, #f6f3ea 0 24%, ${c} 24% 76%, #f6f3ea 76% 100%)` : c,
  };
  return (
    <span className={`pool-mini ${gone ? 'pool-mini--gone' : ''}`} style={style}>
      <b>{n}</b>
    </span>
  );
};

const spinLabel = ([x, y]: [number, number]) => {
  const a = Math.hypot(x, y);
  if (a < 0.07) return 'Center';
  const parts: string[] = [];
  if (y > 0.2) parts.push('Follow');
  else if (y < -0.2) parts.push('Draw');
  if (x > 0.2) parts.push('Right');
  else if (x < -0.2) parts.push('Left');
  return parts.join(' + ') || 'Light';
};

interface PoolUiState {
  caption: { text: string; k: number; bad?: boolean } | null;
  animating: boolean;
  sending: boolean;
  power: number;
  spin: [number, number];
  pocket: number | null;
  pocketManual: boolean;
  ended: boolean;
  dice: { a: number; b: number; rolling: boolean; i: number; winner?: number | null } | null;
  placingBad: boolean;
  locked: boolean;
  shownBalls: boolean[] | null;
  hideGroups: boolean;
}

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};
const Die: React.FC<{ value: number; rolling?: boolean; state?: 'win' | 'lose' | null }> = ({ value, rolling, state }) => (
  <div className={`rr-die ${rolling ? 'rr-die--rolling' : ''} ${state === 'win' ? 'rr-die--win' : state === 'lose' ? 'rr-die--lose' : ''}`}>
    {Array.from({ length: 9 }, (_, i) => (
      <span key={i}>{(PIPS[value] || []).includes(i) ? <i /> : null}</span>
    ))}
  </div>
);

const PoolMatchView: React.FC<{ gameId: string }> = ({ gameId }) => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, subscribeWs, refreshUser } = useApp();

  const [game, setGame] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  const [rematching, setRematching] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fineRef = useRef<HTMLDivElement>(null);
  const spinPadRef = useRef<HTMLDivElement>(null);
  const powerBarRef = useRef<HTMLDivElement>(null);

  const [box, setBox] = useState({ w: 0, h: 0, portrait: false });
  const [ui, setUiState] = useState<PoolUiState>({
    caption: null,
    animating: false,
    sending: false,
    power: 0,
    spin: [0, 0],
    pocket: null,
    pocketManual: false,
    ended: false,
    dice: null,
    placingBad: false,
    locked: false,
    shownBalls: null,
    hideGroups: false,
  });
  const uiRef = useRef(ui);
  const setUi = useCallback((p: Partial<PoolUiState> | ((u: PoolUiState) => Partial<PoolUiState>)) => {
    uiRef.current = { ...uiRef.current, ...(typeof p === 'function' ? p(uiRef.current) : p) };
    setUiState(uiRef.current);
  }, []);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      dlSfx.poolRollStop();
    };
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) dlSfx.poolRollStop();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const fetchGame = useCallback(() => {
    apiFetch(`/api/dl-pvp/pool/game/${gameId}`)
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
      if (msg?.kind === 'pool' && msg?.gameId === gameId) fetchGame();
    });
  }, [subscribeWs, gameId, fetchGame]);

  const me: number | null = game?.you ?? null;
  const isPlayer = me === 0 || me === 1;
  const st = useMemo(() => game?.state || {}, [game?.state]);
  const playing = game?.status === 'playing';
  const finished = game?.status === 'finished';

  const geoKey = st.geo ? `${gameId}:${st.geo.L}:${st.geo.W}:${(st.geo.segs || []).length}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const geo = useMemo(() => makeGeo(st.geo), [geoKey]);

  const latest = useRef({ st, game, me, isPlayer, playing, finished, geo });
  latest.current = { st, game, me, isPlayer, playing, finished, geo };

  const R = useRef<{
    view?: PoolView;
    dpr: number;
    table?: HTMLCanvasElement;
    balls?: BallRenderer;
    q?: Quat[];
    fx: any[];
    disp?: ([number, number] | null)[];
    anim?: {
      shot: DecodedShot;
      start: number;
      lastT: number;
      evi: number;
      dropped: Set<number>;
      brk: boolean;
      side: number;
      shook?: boolean;
    } | null;
    strike?: { t0: number; a: number; pull: number; cue: [number, number] | null } | null;
    shake?: { t0: number; a: number } | null;
    myShot?: number | null;
  }>({ dpr: 1, fx: [] });

  const aimRef = useRef<{
    turnKey: string;
    a: number;
    power: number;
    spin: [number, number];
    cue: [number, number] | null;
    drag: any;
    bar: { y0: number } | null;
    fine: { x: number } | null;
    spinDrag: boolean;
  }>({
    turnKey: '',
    a: 0,
    power: 0,
    spin: [0, 0],
    cue: null,
    drag: null,
    bar: null,
    fine: null,
    spinDrag: false,
  });

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const on = () => {
      const w = el.clientWidth;
      if (!w) return;
      const vw = window.innerWidth || w;
      const vh = window.innerHeight || 800;
      const portrait = vw < 680 && vh > vw * 1.15;
      const h = portrait ? Math.min(Math.max(320, vh - 240), w * 1.85) : Math.min(w * 0.56, Math.max(320, vh - 300));
      setBox((b) => (b.w === w && Math.abs(b.h - h) < 1 && b.portrait === portrait ? b : { w, h, portrait }));
    };
    on();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(on);
      ro.observe(el);
    }
    window.addEventListener('resize', on);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', on);
    };
  }, [game?.status]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !geo || !box.w || !box.h) return;
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const view = makeView(geo, box.w, box.h, box.portrait);
    cv.width = Math.round(box.w * dpr);
    cv.height = Math.round(box.h * dpr);
    cv.style.width = `${box.w}px`;
    cv.style.height = `${box.h}px`;
    const r = R.current;
    r.view = view;
    r.dpr = dpr;
    r.table = buildTable(geo, view, dpr);
    if (!r.balls) r.balls = new BallRenderer();
    r.balls.setup(geo.R * view.s * dpr, box.portrait);
  }, [geo, box]);

  useEffect(() => {
    const r = R.current;
    r.q = Array.from({ length: 16 }, (_, i) => qInit(i * 7919 + gameId.length * 31));
    r.fx = [];
    r.anim = null;
    r.strike = null;
    seenRef.current = { n: null, init: false };
    setUi({ ended: false, animating: false, caption: null, dice: null, pocket: null, pocketManual: false });
  }, [gameId, setUi]);

  const startShot = useCallback(
    (last: any, offset = 0) => {
      const r = R.current;
      const shot = decodeShot(last);
      if (!shot) return false;
      r.anim = {
        shot,
        start: performance.now() - offset * 1000,
        lastT: offset,
        evi: 0,
        dropped: new Set(),
        brk: last.n === 1,
        side: last.side,
      };
      while (r.anim.evi < shot.ev.length && shot.ev[r.anim.evi].t <= offset) r.anim.evi += 1;
      const shown = shot.pre.map((b) => Boolean(b));
      shot.pots.forEach((pt) => {
        if (pt.t <= offset) shown[pt.ball] = false;
      });
      if (r.myShot !== Number(last.n) && offset < 0.05) {
        const pw = Math.max(0, Math.min(1, (Number(last.p) || 0) / 1000));
        r.strike = {
          t0: performance.now() - STRIKE_MS * 0.4,
          a: fromE4(last.a),
          pull: (pw * 0.32 + 0.012) * (r.view?.s || 300) * 0.6,
          cue: shot.pre[0],
        };
        dlSfx.poolCue(pw);
      }
      setUi({ animating: true, caption: null, shownBalls: shown, hideGroups: Boolean(last.assign) });
      return true;
    },
    [setUi]
  );

  const afterShot = useCallback(
    (last: any) => {
      const L = latest.current;
      const s = L.st;
      if (!last) return;
      const msgs: string[] = [];
      if (last.foul) {
        dlSfx.poolFoul();
        msgs.push(`Foul: ${FOUL[last.foul] || last.foul}`);
      } else if (Array.isArray(last.pots) && last.pots.some((p: number[]) => p[1] !== 0)) {
        const n = last.pots.filter((p: number[]) => p[1] !== 0 && p[1] !== 8).length;
        if (n >= 2) msgs.push(n >= 3 ? `${n} balls potted!` : 'Double!');
      }
      if (last.assign && s.groups && L.isPlayer && L.me !== null) {
        const g = s.groups[L.me];
        if (g) msgs.push(`You are ${g === 'solids' ? 'SOLIDS (1–7)' : 'STRIPES (9–15)'}`);
      }
      if (L.playing) {
        const myNext = L.isPlayer && s.turn === L.me;
        if (s.phase === 'break') msgs.push(myNext ? 'Your break — drag cue ball behind line or shoot' : `${L.game?.players?.[s.turn]?.username || 'Opponent'} breaks`);
        else if (s.bih) msgs.push(myNext ? 'Ball in hand — drag the cue ball anywhere' : 'Opponent has ball in hand');
        else if (myNext) msgs.push(last.side === L.me && !last.foul ? 'Keep shooting!' : 'Your turn');
        if (myNext) dlSfx.poolTurn();
      }
      if (msgs.length) {
        const k = Math.random();
        setUi({ caption: { text: msgs.join(' · '), k, bad: Boolean(last.foul) } });
        setTimeout(() => {
          if (alive.current) setUi((u) => (u.caption && u.caption.k === k ? { caption: null } : {}));
        }, 2600);
      }
    },
    [setUi]
  );

  const seenRef = useRef<{ n: number | null; init: boolean }>({ n: null, init: false });

  useEffect(() => {
    if (!game || !geo || (game.status !== 'playing' && game.status !== 'finished')) return;
    const r = R.current;
    const last = st.last;
    const seen = seenRef.current;
    const n = last ? Number(last.n) : -1;

    if (!seen.init) {
      seen.init = true;
      seen.n = n;
      r.disp = (st.balls || []).map((b: any) => (b ? [b[0], b[1]] : null));
      if (game.status === 'playing' && n < 0 && Array.isArray(st.dice) && st.dice.length) {
        (async () => {
          const pairs: number[][] = st.dice;
          for (let i = 0; i < pairs.length; i += 1) {
            const lastPair = i === pairs.length - 1;
            setUi({ dice: { a: pairs[i][0], b: pairs[i][1], rolling: true, i } });
            dlSfx.diceRoll(lastPair ? 0.65 : 0.45);
            await sleep(lastPair ? 620 : 420);
            if (!alive.current) return;
            dlSfx.diceLand();
            setUi({ dice: { a: pairs[i][0], b: pairs[i][1], rolling: false, i, winner: lastPair ? st.starter : null } });
            await sleep(lastPair ? 650 : 200);
          }
          if (alive.current) {
            setUi({ dice: null });
            afterShot({ side: -1 });
          }
        })();
      } else if (game.status === 'finished') {
        setUi({ ended: true });
      }
      return;
    }

    if (n > (seen.n ?? -1)) {
      seen.n = n;
      r.anim = null;
      r.disp = last.pre.map((b: any) => (b ? [b[0], b[1]] : null));
      startShot(last, 0);
    } else if (!r.anim) {
      r.disp = (st.balls || []).map((b: any) => (b ? [b[0], b[1]] : null));
    }
  }, [game, st, geo, startShot, afterShot, setUi]);

  const myTurn = isPlayer && playing && st.turn === me && !ui.ended;
  const canAct = myTurn && !ui.animating && !ui.sending && !ui.dice;
  const canActRef = useRef(false);
  canActRef.current = canAct;
  const bih = st.bih;
  const onEight = isPlayer && me !== null && Array.isArray(st.on8) && Boolean(st.on8[me]);

  useEffect(() => {
    if (!myTurn || ui.animating || !geo) return;
    const key = `${game?.turn}:${st.shots}`;
    const A = aimRef.current;
    if (A.turnKey === key) return;
    A.turnKey = key;
    const balls = st.balls || [];
    A.cue = bih ? (balls[0] ? [balls[0][0], balls[0][1]] : [geo.headX * 0.72, geo.W / 2]) : null;
    A.power = 0;
    A.spin = [0, 0];
    A.drag = null;
    A.bar = null;
    A.fine = null;
    const cue = A.cue || balls[0];
    if (cue) {
      let best: [number, number] | null = null;
      let bd = Infinity;
      for (let i = 1; i < 16; i += 1) {
        const b = balls[i];
        if (!b || !legalFirst(st, me!, i)) continue;
        const d = Math.hypot(b[0] - cue[0], b[1] - cue[1]);
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      if (st.phase === 'break') best = [geo.footX, geo.W / 2];
      if (best) A.a = Math.atan2(best[1] - cue[1], best[0] - cue[0]);
    }
    setUi({ spin: [0, 0], power: 0, pocket: null, pocketManual: false, placingBad: false, locked: false });
  }, [myTurn, ui.animating, game?.turn, st, bih, me, geo, setUi]);

  // 60 FPS Canvas Loop
  const drawRef = useRef<() => void>(() => {});
  drawRef.current = () => {
    const r = R.current;
    const cv = canvasRef.current;
    if (!cv || !r.view || !r.table || !r.balls || !geo) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const { view, dpr } = r;
    if (!r.q) r.q = Array.from({ length: 16 }, (_, i) => qInit(i * 7919 + gameId.length * 31));
    const L = latest.current;
    const s0 = L.st;
    const nowP = performance.now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);

    let shx = 0;
    let shy = 0;
    if (r.shake && nowP - r.shake.t0 < 260) {
      const k = 1 - (nowP - r.shake.t0) / 260;
      shx = (Math.random() - 0.5) * r.shake.a * k * dpr;
      shy = (Math.random() - 0.5) * r.shake.a * k * dpr;
    }
    ctx.setTransform(1, 0, 0, 1, shx, shy);
    ctx.drawImage(r.table, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, shx, shy);
    const P = view.toS;
    const Rpx = geo.R * view.s;

    let pos: ([number, number] | null)[] = r.disp || s0.balls || [];
    const drops: { i: number; x: number; y: number; k: number; pocket: number }[] = [];
    let rollLevel = 0;

    if (r.anim) {
      const A = r.anim;
      const sh = A.shot;
      const t = (nowP - A.start) / 1000;
      const tt = Math.min(t, sh.dur);
      pos = [];
      for (let i = 0; i < 16; i += 1) {
        if (!sh.pre[i]) {
          pos.push(null);
          continue;
        }
        const pot = sh.potAt[i];
        if (pot && tt >= pot.t) {
          const dt = (t - pot.t) * 1000;
          if (dt < DROP_MS) {
            const b = ballAt(sh, i, pot.t);
            if (b) drops.push({ i, x: b.x, y: b.y, k: dt / DROP_MS, pocket: pot.pocket });
          }
          if (!A.dropped.has(i)) {
            A.dropped.add(i);
            const hole = geo.pockets[pot.pocket]?.hole;
            if (hole) r.fx.push({ kind: 'pocket', t0: nowP, x: hole[0], y: hole[1], r: hole[2], color: ballCss(i) });
            const gr = s0.groups;
            const grp = i >= 1 && i <= 7 ? 'solids' : i >= 9 ? 'stripes' : null;
            if (gr && A.side >= 0 && ((grp && gr[A.side] === grp) || (i === 8 && L.finished && L.game?.result?.winner === A.side))) {
              const nGood = A.dropped.size;
              setTimeout(() => dlSfx.poolNice(Math.min(3, nGood - 1)), 140);
            }
            setTimeout(() => {
              if (!alive.current) return;
              setUi((u) => {
                const sb = (u.shownBalls || []).slice();
                sb[i] = false;
                return { shownBalls: sb };
              });
            }, DROP_MS);
          }
          pos.push(null);
          continue;
        }
        const b = ballAt(sh, i, tt);
        if (b) {
          r.q[i] = integrateSpin(sh, i, r.q[i], A.lastT, tt);
          rollLevel += Math.hypot(b.vx, b.vy);
          pos.push([b.x, b.y]);
        } else {
          pos.push(null);
        }
      }

      let budget = 7;
      while (A.evi < sh.ev.length && sh.ev[A.evi].t <= tt) {
        const e = sh.ev[A.evi];
        A.evi += 1;
        if (budget <= 0) continue;
        budget -= 1;
        const p0 = pos[e.i] || sh.pre[e.i];
        const [sx] = p0 ? P(p0[0], p0[1]) : [view.cssW / 2];
        const pan = Math.max(-0.8, Math.min(0.8, (sx / view.cssW) * 2 - 1));
        if (e.k === 1) {
          dlSfx.poolClack(e.s, pan);
          if (e.s > 2.0 && pos[e.i] && pos[e.j]) {
            const mx = (pos[e.i]![0] + pos[e.j]![0]) / 2;
            const my = (pos[e.i]![1] + pos[e.j]![1]) / 2;
            r.fx.push({ kind: 'hit', t0: nowP, x: mx, y: my, a: Math.min(1, e.s / 8) });
          }
          if (e.s > 4.8 && A.brk && !A.shook) {
            A.shook = true;
            r.shake = { t0: nowP, a: Math.min(7, e.s * 0.7) };
          }
        } else if (e.k === 2) dlSfx.poolCushion(e.s, pan);
        else if (e.k === 3) dlSfx.poolPocket(e.s, pan);
      }
      dlSfx.poolRoll(Math.min(1, rollLevel / 7));
      A.lastT = tt;

      if (t >= sh.dur + DROP_MS / 1000 + 0.05) {
        r.anim = null;
        dlSfx.poolRoll(0);
        r.disp = (s0.balls || []).map((b: any) => (b ? [b[0], b[1]] : null));
        pos = r.disp;
        const lastRec = s0.last;
        setTimeout(() => {
          if (!alive.current) return;
          setUi({ animating: false, shownBalls: null, hideGroups: false });
          afterShot(lastRec);
          if (latest.current.finished) {
            setUi({ ended: true });
            const w = latest.current.game?.result?.winner;
            if (latest.current.isPlayer) {
              setTimeout(() => {
                if (w === latest.current.me) {
                  dlSfx.win(2);
                  dlSfx.coins(10, 0.15);
                } else dlSfx.lose();
                refreshUser();
              }, 150);
            }
          }
        }, 0);
      }
    }

    const A = aimRef.current;
    const u = uiRef.current;
    const meNow = L.me;
    const myTurnNow = L.isPlayer && L.playing && s0.turn === meNow && !u.ended;
    const aimingNow = myTurnNow && !r.anim && !u.dice && !u.sending;
    if (aimingNow && s0.bih && A.cue) {
      pos = pos.slice();
      pos[0] = A.cue;
    }

    if (s0.bih === 'kitchen' && !r.anim && L.playing) {
      const kr = tableRect(view, 0, 0, geo.headX, geo.W);
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fillRect(kr.x, kr.y, kr.w, kr.h);
      const h1 = P(geo.headX, 0);
      const h2 = P(geo.headX, geo.W);
      line(ctx, h1[0], h1[1], h2[0], h2[1], 'rgba(255,255,255,0.35)', 1.2, [6, 6]);
      ctx.restore();
    }

    const sc = 1 / dpr;
    for (let i = 0; i < 16; i += 1) {
      const b = pos[i];
      if (!b) continue;
      const [X, Y] = P(b[0], b[1]);
      r.balls.drawShadow(ctx, X, Y, sc);
    }
    for (const d of drops) {
      const hole = geo.pockets[d.pocket]?.hole;
      const hx = hole ? hole[0] : d.x;
      const hy = hole ? hole[1] : d.y;
      const e = d.k * d.k;
      const [X, Y] = P(d.x + (hx - d.x) * e, d.y + (hy - d.y) * e);
      r.balls.draw(ctx, d.i, r.q[d.i], X, Y, sc * (1 - 0.45 * d.k), 1 - 0.85 * d.k);
    }
    for (let i = 15; i >= 0; i -= 1) {
      const b = pos[i];
      if (!b) continue;
      const [X, Y] = P(b[0], b[1]);
      r.balls.draw(ctx, i, r.q[i], X, Y, sc);
    }

    if (L.playing && s0.bih && !r.anim && pos[0]) {
      const [X, Y] = P(pos[0][0], pos[0][1]);
      const pulse = 0.5 + 0.5 * Math.sin(nowP / 220);
      const bad = aimingNow && u.placingBad;
      ring(ctx, X, Y, Rpx * (1.45 + 0.12 * pulse), bad ? 'rgba(244,63,94,0.95)' : `rgba(255,255,255,${0.35 + 0.35 * pulse})`, 1.6);
    }

    if (aimingNow && pos[0]) {
      const cue = pos[0];
      const a = A.a;
      const tr = traceAim(geo, pos, cue, a);
      const [cx, cy] = P(cue[0], cue[1]);
      const [gx, gy] = P(tr.gx, tr.gy);
      const legal = tr.kind !== 'ball' || legalFirst(s0, meNow!, tr.ball);
      line(ctx, cx, cy, gx, gy, u.locked ? 'rgba(252,211,77,0.95)' : 'rgba(255,255,255,0.85)', u.locked ? 1.8 : 1.6, null, 4);
      if (tr.kind === 'ball' && tr.ball !== undefined && tr.n) {
        ring(ctx, gx, gy, Rpx, legal ? 'rgba(255,255,255,0.9)' : 'rgba(244,63,94,0.95)', 1.5, legal ? 'rgba(255,255,255,0.10)' : 'rgba(244,63,94,0.18)');
        if (!legal) {
          const k = Rpx * 0.45;
          line(ctx, gx - k, gy - k, gx + k, gy + k, 'rgba(244,63,94,0.95)', 2);
          line(ctx, gx - k, gy + k, gx + k, gy - k, 'rgba(244,63,94,0.95)', 2);
        } else {
          const ob = pos[tr.ball]!;
          const len = 0.07 + 0.42 * Math.cos(tr.cut || 0);
          const [ox, oy] = P(ob[0], ob[1]);
          const [ex, ey] = P(ob[0] + tr.n[0] * len, ob[1] + tr.n[1] * len);
          line(ctx, ox, oy, ex, ey, 'rgba(255,255,255,0.9)', 1.6, null, 5);
          if (tr.t && (tr.cut || 0) > 0.05) {
            const l2 = 0.05 + 0.2 * Math.sin(tr.cut || 0);
            const [tx2, ty2] = P(tr.gx + tr.t[0] * l2, tr.gy + tr.t[1] * l2);
            line(ctx, gx, gy, tx2, ty2, 'rgba(180,220,255,0.65)', 1.2, [4, 4]);
          }
        }
      } else if (tr.kind === 'cushion' && tr.nx !== undefined && tr.ny !== undefined) {
        ring(ctx, gx, gy, Rpx, 'rgba(255,255,255,0.75)', 1.3, 'rgba(255,255,255,0.06)');
        const dn = tr.dx * tr.nx + tr.dy * tr.ny;
        const rx = tr.dx - 2 * dn * tr.nx;
        const ry = tr.dy - 2 * dn * tr.ny;
        const [rx2, ry2] = P(tr.gx + rx * 0.14, tr.gy + ry * 0.14);
        line(ctx, gx, gy, rx2, ry2, 'rgba(255,255,255,0.45)', 1.2, [4, 5]);
      } else if (tr.kind === 'pocket') {
        ring(ctx, gx, gy, Rpx, 'rgba(255,255,255,0.5)', 1.2);
      }

      const [dxs, dys] = view.dirS(Math.cos(a), Math.sin(a));
      let pull = 0;
      if (r.strike) {
        const k = Math.min(1, (nowP - r.strike.t0) / STRIKE_MS);
        pull = (1 - k * k) * r.strike.pull;
      } else {
        pull = (u.power || 0) * 0.32 * view.s + 0.012 * view.s;
      }
      const side = (u.spin[0] || 0) * geo.tip * Rpx * 0.9;
      const tipx = cx - dxs * (Rpx + 2 + pull) - dys * side;
      const tipy = cy - dys * (Rpx + 2 + pull) + dxs * side;
      drawCue(ctx, tipx, tipy, dxs, dys, 1.42 * view.s, Math.max(3.2, 0.012 * view.s));
    } else if (r.strike && (r.strike.cue || pos[0])) {
      const sc0 = r.strike.cue || pos[0]!;
      const [cx, cy] = P(sc0[0], sc0[1]);
      const [dxs, dys] = view.dirS(Math.cos(r.strike.a), Math.sin(r.strike.a));
      const k = Math.min(1, (nowP - r.strike.t0) / STRIKE_MS);
      const fade = r.anim ? Math.max(0, 1 - (nowP - r.strike.t0 - STRIKE_MS) / 350) : 1;
      if (fade > 0) {
        drawCue(
          ctx,
          cx - dxs * (Rpx + 2 + (1 - k * k) * r.strike.pull),
          cy - dys * (Rpx + 2 + (1 - k * k) * r.strike.pull),
          dxs,
          dys,
          1.42 * view.s,
          Math.max(3.2, 0.012 * view.s),
          fade
        );
      } else {
        r.strike = null;
      }
    } else if (L.playing && !r.anim && !u.dice && pos[0] && !s0.bih) {
      const [cx, cy] = P(pos[0][0], pos[0][1]);
      const la = s0.last && Number.isFinite(Number(s0.last.a)) ? fromE4(s0.last.a) : 0;
      const [dxs, dys] = view.dirS(Math.cos(la), Math.sin(la));
      const wob = Math.sin(nowP / 900) * 0.02;
      const c = Math.cos(wob);
      const sn = Math.sin(wob);
      const ddx = dxs * c - dys * sn;
      const ddy = dxs * sn + dys * c;
      drawCue(ctx, cx - ddx * (Rpx + 0.05 * view.s), cy - ddy * (Rpx + 0.05 * view.s), ddx, ddy, 1.42 * view.s, Math.max(3.2, 0.012 * view.s), 0.45);
    }

    if (aimingNow && L.isPlayer && Array.isArray(s0.on8) && s0.on8[meNow!]) {
      geo.pockets.forEach((p) => {
        const hole = p.hole || [p.mx, p.my, p.hw];
        const [X, Y] = P(hole[0], hole[1]);
        const sel = u.pocket === p.i;
        const pulse = 0.5 + 0.5 * Math.sin(nowP / 260);
        ring(
          ctx,
          X,
          Y,
          hole[2] * view.s * (sel ? 1.05 + 0.08 * pulse : 0.95),
          sel ? '#fca31e' : 'rgba(255,255,255,0.55)',
          sel ? 3 : 1.5,
          sel ? 'rgba(252,163,30,0.2)' : null,
          sel ? 14 : 0
        );
        if (sel) {
          ctx.save();
          ctx.fillStyle = '#fca31e';
          ctx.font = `900 ${Math.max(10, Rpx * 1.1)}px Arial`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('8', X, Y + 1);
          ctx.restore();
        }
      });
    }

    r.fx = r.fx.filter((f) => nowP - f.t0 < 700);
    for (const f of r.fx) {
      const k = (nowP - f.t0) / 700;
      const [X, Y] = P(f.x, f.y);
      if (f.kind === 'pocket') ring(ctx, X, Y, f.r * view.s * (0.8 + 0.9 * k), f.color, 3 * (1 - k), null, 18 * (1 - k));
      else if (f.kind === 'hit' && k < 0.35) ring(ctx, X, Y, Rpx * (0.3 + 2.4 * k), `rgba(255,255,255,${0.7 * f.a * (1 - k / 0.35)})`, 1.6);
    }
  };

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      try {
        drawRef.current();
      } catch {
        // ignore transient draw frame error
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Auto-suggest 8-ball pocket along aim ray
  useEffect(() => {
    if (!onEight || !canAct || !geo) return undefined;
    const t = setInterval(() => {
      if (uiRef.current.pocketManual) return;
      const s0 = latest.current.st;
      const pos: ([number, number] | null)[] =
        aimRef.current.cue && s0.bih
          ? (() => {
              const p = (s0.balls || []).slice();
              p[0] = aimRef.current.cue;
              return p;
            })()
          : R.current.disp || s0.balls || [];
      if (!pos[0] || !pos[8]) return;
      const tr = traceAim(geo, pos, pos[0], aimRef.current.a);
      if (tr.kind === 'ball' && tr.ball === 8 && tr.n) {
        const pk = pocketAlong(geo, pos, pos[8], tr.n, 8);
        if (pk >= 0 && pk !== uiRef.current.pocket) setUi({ pocket: pk });
      }
    }, 120);
    return () => clearInterval(t);
  }, [onEight, canAct, geo, setUi]);

  // Pointer & Keyboard Helpers
  const canvasPoint = (e: React.PointerEvent | PointerEvent): [number, number] | null => {
    const cv = canvasRef.current;
    if (!cv) return null;
    const rc = cv.getBoundingClientRect();
    return [e.clientX - rc.left, e.clientY - rc.top];
  };

  const tablePoint = (e: React.PointerEvent | PointerEvent): [number, number] | null => {
    const q = canvasPoint(e);
    const v = R.current.view;
    if (!q || !v) return null;
    return v.toT(q[0], q[1]);
  };

  const cueNow = (): [number, number] | null => {
    const A = aimRef.current;
    const s0 = latest.current.st;
    if (s0.bih && A.cue) return A.cue;
    return (R.current.disp || s0.balls || [])[0] || null;
  };

  const setAimTo = (p: [number, number]) => {
    const c = cueNow();
    if (!c) return;
    if (Math.hypot(p[0] - c[0], p[1] - c[1]) < (geo?.R || 0.03) * 1.3) return;
    aimRef.current.a = Math.atan2(p[1] - c[1], p[0] - c[0]);
  };

  const putPower = (pw: number) => {
    aimRef.current.power = pw;
    if (pw === 0 ? uiRef.current.power !== 0 : Math.abs(pw - uiRef.current.power) > 0.004) setUi({ power: pw });
  };

  const putSpin = (sp: [number, number]) => {
    aimRef.current.spin = sp;
    setUi({ spin: sp });
  };

  const pocketAt = (p: [number, number]) => {
    if (!geo) return -1;
    let best = -1;
    let bd = Infinity;
    geo.pockets.forEach((pk) => {
      const hole = pk.hole || [pk.mx, pk.my, pk.hw];
      const d = Math.hypot(p[0] - hole[0], p[1] - hole[1]);
      if (d < hole[2] * 1.4 && d < bd) {
        bd = d;
        best = pk.i;
      }
    });
    return best;
  };

  const shoot = async () => {
    const L = latest.current;
    const s0 = L.st;
    const u = uiRef.current;
    if (!canActRef.current || !geo) return;
    const A = aimRef.current;
    const power01 = A.power;
    const pw = Math.max(1, Math.min(1000, Math.round(power01 * 1000)));
    const sp = A.spin;
    let sx = Math.round(sp[0] * 1000);
    let sy = Math.round(sp[1] * 1000);
    const m = Math.hypot(sx, sy);
    if (m > 1000) {
      sx = Math.trunc((sx * 1000) / m);
      sy = Math.trunc((sy * 1000) / m);
    }

    const body: any = {
      game_id: L.game.game_id,
      angle: toE4(A.a),
      power: pw,
      spin_x: sx,
      spin_y: sy,
    };

    if (s0.bih) {
      let c = A.cue;
      if (!c) return toast('Place the cue ball first.', 'error');
      const balls = s0.balls || [];
      if (!placeOk(geo, balls, c[0], c[1], s0.bih === 'kitchen', 0.0001)) {
        c = nearestValid(geo, balls, c[0], c[1], s0.bih === 'kitchen', null);
        if (!c) return toast('Cue ball cannot be placed there.', 'error');
      }
      body.cue_x = Math.round(c[0] * 10000);
      body.cue_y = Math.round(c[1] * 10000);
    }

    if (Array.isArray(s0.on8) && s0.on8[L.me!]) {
      if (u.pocket === null || u.pocket === undefined) {
        dlSfx.error();
        return toast('Click a pocket to call the 8-ball first!', 'error');
      }
      body.pocket = u.pocket;
    }

    const r = R.current;
    const cuePos = s0.bih ? A.cue : (R.current.disp || s0.balls || [])[0];
    r.strike = {
      t0: performance.now(),
      a: A.a,
      pull: (power01 * 0.32 + 0.012) * (r.view?.s || 300),
      cue: cuePos ? [cuePos[0], cuePos[1]] : null,
    };
    setTimeout(() => dlSfx.poolCue(power01), STRIKE_MS * 0.8);
    A.power = 0;
    setUi({ sending: true, power: 0 });
    r.myShot = (s0.shots || 0) + 1;

    try {
      const res = await apiFetch('/api/dl-pvp/pool/action', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res?.game) setGame(res.game);
    } catch (err: any) {
      r.strike = null;
      r.myShot = null;
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      if (alive.current) setUi({ sending: false });
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canActRef.current || !geo) return;
    const p = tablePoint(e);
    if (!p) return;
    const A = aimRef.current;
    const s0 = latest.current.st;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (onEight) {
      const k = pocketAt(p);
      if (k >= 0) {
        setUi({ pocket: k, pocketManual: true });
        dlSfx.poolCall();
        return;
      }
    }
    const c = cueNow();
    if (s0.bih && c && Math.hypot(p[0] - c[0], p[1] - c[1]) < geo.R * 2.4) {
      A.drag = { kind: 'bih', from: [c[0], c[1]], last: [c[0], c[1]] };
      return;
    }
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      const q = canvasPoint(e);
      if (!q) return;
      A.drag = { kind: 'stroke', sx: q[0], sy: q[1] };
      putPower(0);
    } else {
      A.drag = { kind: 'rotate', prev: p };
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canActRef.current || !geo) return;
    const p = tablePoint(e);
    if (!p) return;
    const A = aimRef.current;
    const s0 = latest.current.st;
    const d = A.drag;
    if (!d) {
      if (e.pointerType === 'mouse' && !uiRef.current.locked) setAimTo(p);
      return;
    }
    if (d.kind === 'bih') {
      const kitchen = s0.bih === 'kitchen';
      const x = Math.max(geo.R, Math.min(kitchen ? geo.headX : geo.L - geo.R, p[0]));
      const y = Math.max(geo.R, Math.min(geo.W - geo.R, p[1]));
      const ok = placeOk(geo, s0.balls || [], x, y, kitchen, 0.0004);
      A.cue = [x, y];
      if (ok) d.last = [x, y];
      if (uiRef.current.placingBad === ok) setUi({ placingBad: !ok });
    } else if (d.kind === 'stroke') {
      const q = canvasPoint(e);
      const v = R.current.view;
      if (!q || !v) return;
      const dv = v.dirS(Math.cos(A.a), Math.sin(A.a));
      const back = -((q[0] - d.sx) * dv[0] + (q[1] - d.sy) * dv[1]);
      const maxPull = Math.max(120, Math.min(260, v.s * 0.45));
      putPower(Math.max(0, Math.min(1, back / maxPull)));
    } else if (d.kind === 'rotate') {
      const c = cueNow();
      if (c && d.prev) {
        const a0 = Math.atan2(d.prev[1] - c[1], d.prev[0] - c[0]);
        const a1 = Math.atan2(p[1] - c[1], p[0] - c[0]);
        let da = a1 - a0;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        A.a += da * (Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.25 ? 0.6 : 1);
      }
      d.prev = p;
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const A = aimRef.current;
    const d = A.drag;
    if (!d) return;
    A.drag = null;
    const s0 = latest.current.st;
    if (d.kind === 'bih' && geo) {
      const kitchen = s0.bih === 'kitchen';
      if (!A.cue || !placeOk(geo, s0.balls || [], A.cue[0], A.cue[1], kitchen, 0.0004)) {
        A.cue = nearestValid(geo, s0.balls || [], A.cue ? A.cue[0] : d.from[0], A.cue ? A.cue[1] : d.from[1], kitchen, d.last || d.from);
      }
      setUi({ placingBad: false });
      dlSfx.poolPlace();
    } else if (d.kind === 'stroke') {
      if (A.power >= 0.02) void shoot();
      else {
        const locked = !uiRef.current.locked;
        if (!locked) {
          const q = tablePoint(e);
          if (q) setAimTo(q);
        }
        A.power = 0;
        setUi({ power: 0, locked });
        dlSfx.select();
      }
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!canActRef.current) return;
    const step = (e.shiftKey ? 0.015 : 0.08) * (Math.PI / 180);
    aimRef.current.a += (e.deltaY > 0 ? 1 : -1) * step;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!canActRef.current) return;
      const tag = (e.target as HTMLElement)?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const step = (e.shiftKey ? 0.03 : 0.28) * (Math.PI / 180);
      aimRef.current.a += (e.key === 'ArrowLeft' ? 1 : -1) * step;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Power Bar Handlers
  const barDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canActRef.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    aimRef.current.bar = { y0: e.clientY };
    putPower(0);
  };
  const barMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = aimRef.current.bar;
    if (!b) return;
    const h = powerBarRef.current?.clientHeight || 200;
    putPower(Math.max(0, Math.min(1, (e.clientY - b.y0) / (h * 0.88))));
  };
  const barUp = () => {
    if (!aimRef.current.bar) return;
    aimRef.current.bar = null;
    if (aimRef.current.power >= 0.02 && canActRef.current) void shoot();
    else putPower(0);
  };

  // Fine Aim Strip Handlers
  const fineDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canActRef.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    aimRef.current.fine = { x: e.clientX };
  };
  const fineMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const f = aimRef.current.fine;
    if (!f) return;
    const dx = e.clientX - f.x;
    f.x = e.clientX;
    aimRef.current.a -= dx * 0.0005;
    const el = fineRef.current;
    if (el) {
      const x = (Number(el.dataset.x) || 0) + dx;
      el.dataset.x = String(x);
      el.style.backgroundPosition = `0 0, ${x}px 0`;
    }
  };
  const fineUp = () => {
    aimRef.current.fine = null;
  };

  // Spin Pad Handlers
  const spinSet = (e: React.PointerEvent<HTMLDivElement>) => {
    const rc = spinPadRef.current?.getBoundingClientRect();
    if (!rc || !rc.width || !rc.height) return;
    let x = ((e.clientX - rc.left) / rc.width) * 2 - 1;
    let y = -(((e.clientY - rc.top) / rc.height) * 2 - 1);
    const m = Math.hypot(x, y);
    if (m > 0.96) {
      x = (x / m) * 0.96;
      y = (y / m) * 0.96;
    }
    if (Math.hypot(x, y) < 0.07) {
      x = 0;
      y = 0;
    }
    putSpin([x, y]);
  };
  const spinDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canActRef.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    aimRef.current.spinDrag = true;
    spinSet(e);
  };
  const spinMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (aimRef.current.spinDrag) spinSet(e);
  };
  const spinUp = () => {
    aimRef.current.spinDrag = false;
  };

  async function rematch() {
    if (!user || rematching) return;
    setRematching(true);
    dlSfx.chip();
    try {
      const P = [game.players?.[0], game.players?.[1]];
      const vsBot = Boolean(P[1 - (me ?? 0)]?.is_bot);
      const res = await apiFetch('/api/dl-pvp/pool/create', {
        method: 'POST',
        body: JSON.stringify({ amount: game.bet, vsBot }),
      });
      if (typeof res.balance === 'number') setBalanceLocal(res.balance);
      if (res?.game?.game_id) navigate(`${POOL_PATH}/${res.game.game_id}`);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setRematching(false);
    }
  }

  if (missing) {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>8-Ball Pool match not found</h2>
          <Link to={POOL_PATH} className="bevel-gold dlp-wait-btn">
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
          <h2>Loading 8-Ball Pool table…</h2>
        </div>
      </div>
    );
  }
  if (game.status === 'waiting') {
    return (
      <div className="xg-page dlp-page">
        <DlPvpWaitingRoom kind="pool" routeBase={POOL_PATH} title="8-BALL POOL" game={game} onRefresh={fetchGame} />
      </div>
    );
  }
  if (game.status === 'cancelled') {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>Match cancelled &amp; stakes refunded.</h2>
          <Link to={POOL_PATH} className="bevel-gold dlp-wait-btn">
            BACK TO LOBBY
          </Link>
        </div>
      </div>
    );
  }

  const P = [game.players?.[0], game.players?.[1]];
  const left = isPlayer ? me! : 0;
  const right = 1 - left;
  const winner = finished ? game.result?.winner : null;
  const iWon = isPlayer && winner === me;
  const balls = st.balls || [];
  const groups = st.groups;
  const spin = ui.spin;
  const showControls = isPlayer && playing && !ui.ended;

  const seat = (side: number, align: 'left' | 'right') => {
    const p = P[side];
    const turnNow = playing && !ui.ended && st.turn === side && !ui.animating && !ui.dice;
    const g = groups && !(ui.animating && ui.hideGroups) ? groups[side] : null;
    const nums = g === 'solids' ? [1, 2, 3, 4, 5, 6, 7] : g === 'stripes' ? [9, 10, 11, 12, 13, 14, 15] : [];
    const onTable = (n: number) => (ui.animating && Array.isArray(ui.shownBalls) ? ui.shownBalls[n] : Boolean(balls[n]));
    const on8 = playing && !ui.animating && Array.isArray(st.on8) && Boolean(st.on8[side]);
    return (
      <div className={`pool-seat ${turnNow ? 'pool-seat--turn' : ''} ${align === 'right' ? 'pool-seat--right' : ''}`}>
        <Avatar username={p?.username || '?'} xp={p?.xp || 0} size={42} />
        <div className="pool-seat-info">
          <div className="pool-seat-name">
            <span>{p?.username || 'Player'}</span>
            {p?.is_bot && <span className="dl-bot-tag">BOT</span>}
            {me === side && <span className="dl-you-tag">YOU</span>}
          </div>
          <div className="pool-seat-balls">
            {nums.length ? (
              nums.map((n) => <MiniBall key={n} n={n} gone={!onTable(n)} size={15} />)
            ) : (
              <span style={{ fontSize: 10, fontWeight: 900, color: '#9f96df', letterSpacing: '0.1em' }}>
                {st.phase === 'break' ? (st.turn === side ? 'BREAKING' : 'WAITING') : 'OPEN TABLE'}
              </span>
            )}
            {on8 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
                <MiniBall n={8} size={15} />
                <span style={{ fontSize: 10, fontWeight: 900, color: '#fca31e' }}>ON 8</span>
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="xg-page dlp-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/pool.svg" width={26} height={26} alt="" />
          <h1>8-BALL POOL</h1>
          <span className="xg-rtp-pill">3D SPIN PHYSICS · REAL CUE CONTROL · 1.88x</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to={POOL_PATH} className="bevel" style={{ padding: '7px 14px', fontSize: 12, fontWeight: 800 }}>
            ← LOBBY
          </Link>
        </div>
      </div>

      {/* Top Seats + Pot */}
      <div className="pool-top">
        {seat(left, 'left')}
        <div className="pool-pot">
          <span>WINNER TAKES</span>
          <div className="pool-pot-val">
            <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
            <strong>{formatGems(game.payout)}</strong>
          </div>
        </div>
        {seat(right, 'right')}
      </div>

      {/* Canvas Table + Right Spin & Power Bar */}
      <div className="pool-arena-row">
        <div ref={wrapRef} className="pool-stage" style={{ height: box.h || 420 }}>
          <canvas
            ref={canvasRef}
            className={`pool-canvas ${canAct ? (bih ? 'pool-canvas--hand' : 'pool-canvas--aim') : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
            onContextMenu={(e) => e.preventDefault()}
          />

          {ui.caption && (
            <div className="pool-caption">
              <span className={`pool-caption__pill ${ui.caption.bad ? 'pool-caption__pill--bad' : ''}`}>
                {ui.caption.text}
              </span>
            </div>
          )}

          {ui.dice && (
            <div className="pool-overlay">
              <div className="uno-end-overlay" style={{ position: 'relative', left: 'auto', top: 'auto', transform: 'none' }}>
                <div className="uno-dice-row" style={{ marginBottom: 10 }}>
                  {[left, right].map((s2) => {
                    const v = s2 === 0 ? ui.dice!.a : ui.dice!.b;
                    const stt =
                      ui.dice!.rolling || ui.dice!.winner === undefined || ui.dice!.winner === null
                        ? null
                        : ui.dice!.winner === s2
                          ? 'win'
                          : 'lose';
                    return (
                      <div key={`${ui.dice!.i}-${s2}`} className="uno-dice-col">
                        <Die value={v} rolling={ui.dice!.rolling} state={stt} />
                        <span>{P[s2]?.username || 'Player'}</span>
                      </div>
                    );
                  })}
                </div>
                <span style={{ fontSize: 12, fontWeight: 900, color: '#fca31e', letterSpacing: '0.08em' }}>
                  {ui.dice.winner !== undefined && ui.dice.winner !== null
                    ? `${P[ui.dice.winner]?.username || 'Player'} BREAKS!`
                    : 'ROLLING FOR THE BREAK…'}
                </span>
              </div>
            </div>
          )}

          {ui.ended && winner !== null && winner !== undefined && (
            <div className="pool-overlay">
              <div className="uno-end-overlay" style={{ position: 'relative', left: 'auto', top: 'auto', transform: 'none' }}>
                {isPlayer ? (
                  <>
                    <h2 className={iWon ? 'win' : 'lose'}>{iWon ? 'YOU WIN!' : 'YOU LOSE'}</h2>
                    <div className="rr-end-amt" style={{ color: iWon ? '#59e878' : '#ff6b6b' }}>
                      <img src="/assets/icons/coin.png" width={20} height={20} alt="" />
                      <span>{iWon ? `+${formatGems(game.payout)}` : `-${formatGems(game.bet)}`}</span>
                    </div>
                  </>
                ) : (
                  <h2 className="win">{P[winner]?.username || 'Winner'} WINS!</h2>
                )}
                <p style={{ margin: '6px 0 0', fontSize: 12, fontWeight: 700, color: '#ada3ef' }}>
                  {reasonText(game.result?.reason, P[winner]?.username || 'Winner', P[1 - winner]?.username || 'Opponent')}
                </p>
                <div className="uno-end-btns">
                  {isPlayer && user && (
                    <button
                      type="button"
                      className="bevel-gold"
                      style={{ padding: '10px 20px', fontSize: 13, fontWeight: 900 }}
                      disabled={rematching}
                      onClick={() => void rematch()}
                    >
                      {rematching ? 'STARTING…' : '⚡ PLAY AGAIN'}
                    </button>
                  )}
                  <Link to={POOL_PATH} className="bevel-purple" style={{ padding: '10px 18px', fontSize: 13, fontWeight: 900 }}>
                    LOBBY
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>

        {showControls && (
          <div className="pool-side">
            <div className="pool-spin-box">
              <div
                ref={spinPadRef}
                className={`pool-spin ${canAct ? '' : 'pool-spin--off'}`}
                onPointerDown={spinDown}
                onPointerMove={spinMove}
                onPointerUp={spinUp}
                onPointerCancel={spinUp}
                onDoubleClick={() => putSpin([0, 0])}
                title="Cue Spin (double-click to reset)"
              >
                <span className="pool-spin__dot" style={{ left: `${50 + spin[0] * 46}%`, top: `${50 - spin[1] * 46}%` }} />
                <span className="pool-spin__cross" />
              </div>
              <span className="pool-spin-lbl">{spinLabel(spin)}</span>
            </div>

            <div
              ref={powerBarRef}
              className={`pool-bar ${canAct ? '' : 'pool-bar--off'}`}
              onPointerDown={barDown}
              onPointerMove={barMove}
              onPointerUp={barUp}
              onPointerCancel={barUp}
              title="Pull down & release to shoot"
            >
              <div className="pool-bar__fill" style={{ height: `${Math.round((ui.power || 0) * 100)}%` }} />
              <div className="pool-bar__cue" style={{ transform: `translateY(${(ui.power || 0) * 88}%)` }} />
              <span className="pool-bar__pct">{Math.round((ui.power || 0) * 100)}%</span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Fine-Tune Aim Strip */}
      {showControls && (
        <div className="pool-controls">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              ref={fineRef}
              className={`pool-fine ${canAct ? '' : 'pool-fine--off'}`}
              onPointerDown={fineDown}
              onPointerMove={fineMove}
              onPointerUp={fineUp}
              onPointerCancel={fineUp}
              title="Drag left/right for micro-aim adjustment"
            />
            <div className="pool-hint-row">
              {canAct
                ? bih
                  ? 'BALL IN HAND: Drag cue ball to position · then aim & pull back to shoot'
                  : onEight
                    ? ui.pocket !== null
                      ? `8-BALL CALLED: ${(box.portrait ? POCKET_NAME_PORTRAIT : POCKET_NAME)[ui.pocket]} pocket · Pull back or drag power bar to shoot`
                      : 'ON THE 8-BALL: Click any pocket to call your shot!'
                    : ui.locked
                      ? 'AIM LOCKED · Use fine-tune bar or power bar · Click table to unlock'
                      : 'Move mouse to aim · Click to lock · Pull back on table or drag right power bar to shoot'
                : ui.animating
                  ? 'BALLS IN MOTION…'
                  : `${P[st.turn]?.username || 'Opponent'} IS AIMING…`}
            </div>
          </div>
        </div>
      )}

      <div className="rr-fair-strip">
        <span>
          SEED HASH: <code>{String(game.server_seed_hash || '').slice(0, 28)}…</code>
          <span style={{ marginLeft: 10 }}>Server-authoritative 250Hz physics</span>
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

export const PoolPage: React.FC = () => {
  const { id } = useParams();
  if (id) return <PoolMatchView gameId={id} />;
  return (
    <DlPvpLobby
      kind="pool"
      routeBase={POOL_PATH}
      title="8-BALL POOL"
      subtitle="1v1 · 3D SPIN PHYSICS · 1.88x POT"
      icon="/assets/icons/pool.svg"
      rulesHint="Real server-authoritative 8-Ball Pool with 3D quaternion spin, ghostball aiming, ball-in-hand & called 8-ball pockets!"
      previewNode={
        <div className="dlp-preview-art" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <MiniBall n={1} size={34} />
          <MiniBall n={8} size={42} />
          <MiniBall n={11} size={34} />
        </div>
      }
    />
  );
};

export default PoolPage;
