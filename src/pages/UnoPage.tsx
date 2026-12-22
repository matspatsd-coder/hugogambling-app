import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { dlSfx } from '../utils/dlSfx';
import { Avatar } from '../components/Avatar';
import { DlPvpLobby, DlPvpWaitingRoom } from '../components/DlPvpLobby';
import { LiveBetsTable } from '../components/LiveBetsTable';
import { Pinwheel, UNO_COLORS, UnoBack, UnoCard, UnoCardObj } from '../games/uno/UnoCard';
import '../games/pixel/roulette.css';
import '../games/uno/uno.css';
import './ExtraGames.css';
import './DlGames.css';

const UNO_PATH = '/uno';
const COLOR_ORDER: Record<string, number> = { red: 0, yellow: 1, green: 2, blue: 3, wild: 4 };
const VALUE_RANK = (v: string) =>
  /^\d$/.test(v) ? Number(v) : ({ skip: 10, reverse: 11, draw2: 12, wild: 13, wild4: 14 }[v] ?? 15);
const sortHand = (h?: UnoCardObj[]) =>
  [...(h || [])].sort(
    (a, b) =>
      (COLOR_ORDER[a.color] ?? 9) - (COLOR_ORDER[b.color] ?? 9) ||
      VALUE_RANK(a.value) - VALUE_RANK(b.value) ||
      a.id - b.id
  );
const COLOR_NAME: Record<string, string> = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };
const PICK_COLORS = ['red', 'yellow', 'green', 'blue'];

const FW = 92;
const FH = 136;
let UID = 0;
const uid = () => {
  UID += 1;
  return `u${UID}`;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface FlyPt {
  x: number;
  y: number;
  s: number;
  r: number;
}
const at = (rc: BoxRect | null, rot = 0): FlyPt =>
  rc ? { x: rc.x + rc.w / 2 - FW / 2, y: rc.y + rc.h / 2 - FH / 2, s: rc.w / FW, r: rot } : { x: 0, y: 0, s: 0.5, r: rot };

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

interface FlySpec {
  id: string;
  card: UnoCardObj | null;
  flip?: boolean;
  from: FlyPt;
  to: FlyPt;
  dur: number;
  delay?: number;
  arc?: number;
}

const FlyCard: React.FC<{ f: FlySpec; onDone: (id: string) => void }> = ({ f, onDone }) => {
  const ref = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') {
      onDone(f.id);
      return undefined;
    }
    const mid = {
      x: (f.from.x + f.to.x) / 2,
      y: Math.min(f.from.y, f.to.y) - (f.arc ?? 40),
      s: Math.max(f.from.s, f.to.s) * 1.06,
      r: (f.from.r + f.to.r) / 2,
    };
    const tf = (p: FlyPt) => `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg) scale(${p.s})`;
    const a = el.animate(
      [{ transform: tf(f.from) }, { transform: tf(mid), offset: 0.55 }, { transform: tf(f.to) }],
      { duration: f.dur, delay: f.delay || 0, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' }
    );
    let b: Animation | null = null;
    if (inner.current && f.flip) {
      b = inner.current.animate(
        [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: 0.25 }, { transform: 'rotateY(0deg)' }],
        { duration: f.dur, delay: f.delay || 0, easing: 'ease-in-out', fill: 'both' }
      );
    }
    a.onfinish = () => onDone(f.id);
    return () => {
      a.onfinish = null;
      a.cancel();
      if (b) b.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const backOnly = !f.card;
  return (
    <div
      ref={ref}
      className="uno-fly"
      style={{ transform: `translate(${f.from.x}px, ${f.from.y}px) rotate(${f.from.r}deg) scale(${f.from.s})` }}
    >
      <div ref={inner} className="uno-fly__in" style={f.flip ? { transform: 'rotateY(180deg)' } : undefined}>
        {f.card && (
          <div className="uno-fly__face">
            <UnoCard card={f.card} size="lg" />
          </div>
        )}
        {(f.flip || backOnly) && (
          <div className={`uno-fly__face ${backOnly ? '' : 'uno-fly__face--back'}`}>
            <UnoBack size="lg" />
          </div>
        )}
      </div>
    </div>
  );
};

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const Die: React.FC<{ value: number; rolling?: boolean; state?: 'win' | 'lose' | null }> = ({
  value,
  rolling,
  state,
}) => (
  <div className={`rr-die ${rolling ? 'rr-die--rolling' : ''} ${state === 'win' ? 'rr-die--win' : state === 'lose' ? 'rr-die--lose' : ''}`}>
    {Array.from({ length: 9 }, (_, i) => (
      <span key={i}>{(PIPS[value] || []).includes(i) ? <i /> : null}</span>
    ))}
  </div>
);

const playEvents = (log: any[]) =>
  (log || []).filter((e) => e && ['play', 'draw', 'pass', 'penalty', 'uno'].includes(e.t));

const groupsOf = (events: any[]) => {
  const out: { at: number; key: string; events: any[] }[] = [];
  events.forEach((e, idx) => {
    const atVal = Number(e.at || 0);
    const last = out[out.length - 1];
    if (last && last.at === atVal && atVal > 0) {
      last.events.push(e);
    } else {
      out.push({ at: atVal, key: `${atVal}:${idx}`, events: [e] });
    }
  });
  return out;
};

interface DispState {
  top: UnoCardObj | null;
  under: UnoCardObj | null;
  topRot?: number;
  color: string | null;
  hand: UnoCardObj[];
  counts: [number, number];
  drawCount: number;
  turn: number | null;
}

const UnoMatchView: React.FC<{ gameId: string }> = ({ gameId }) => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, subscribeWs, refreshUser } = useApp();

  const [game, setGame] = useState<any>(null);
  const [missing, setMissing] = useState(false);

  const [tableEl, setTableElState] = useState<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLDivElement | null>(null);
  const setTableEl = useCallback((el: HTMLDivElement | null) => {
    tableRef.current = el;
    setTableElState(el);
  }, []);
  const { w: TW } = useElBox(tableEl);

  const drawRef = useRef<HTMLDivElement>(null);
  const discardRef = useRef<HTMLDivElement>(null);
  const myFanRef = useRef<HTMLDivElement>(null);
  const oppFanRef = useRef<HTMLDivElement>(null);

  const [disp, setDispState] = useState<DispState | null>(null);
  const dispRef = useRef<DispState | null>(null);
  const setDisp = useCallback((p: Partial<DispState> | ((d: DispState) => Partial<DispState>)) => {
    const cur: DispState = dispRef.current || {
      top: null,
      under: null,
      color: null,
      hand: [],
      counts: [0, 0],
      drawCount: 108,
      turn: null,
    };
    const next = { ...cur, ...(typeof p === 'function' ? p(cur) : p) };
    dispRef.current = next;
    setDispState(next);
  }, []);

  const [flies, setFlies] = useState<FlySpec[]>([]);
  const landCbs = useRef(new Map<string, () => void>());
  const [fx, setFx] = useState<any[]>([]);
  const [dice, setDice] = useState<{ a: number; b: number; rolling: boolean; i: number; winner?: number | null } | null>(null);
  const [caption, setCaption] = useState<{ text: string; k: string } | null>(null);
  const [sending, setSending] = useState<string | number | null>(null);
  const [anim, setAnim] = useState(false);
  const [ended, setEnded] = useState(false);
  const [picker, setPicker] = useState<{ card: number; drawn: boolean; at: number } | null>(null);
  const [rematching, setRematching] = useState(false);

  const seenCount = useRef<number | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    seenCount.current = null;
    busy.current = false;
    dispRef.current = null;
    setDispState(null);
    setEnded(false);
    setPicker(null);
    return () => {
      alive.current = false;
    };
  }, [gameId]);

  const fetchGame = useCallback(() => {
    apiFetch(`/api/dl-pvp/uno/game/${gameId}`)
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
      if (msg?.kind === 'uno' && msg?.gameId === gameId) fetchGame();
    });
  }, [subscribeWs, gameId, fetchGame]);

  const me: number | null = game?.you ?? null;
  const isPlayer = me === 0 || me === 1;
  const B = isPlayer ? me : 0;
  const T = 1 - B;
  const st = useMemo(() => game?.state || {}, [game?.state]);
  const playing = game?.status === 'playing';
  const finished = game?.status === 'finished';
  const events = useMemo(() => playEvents(game?.log), [game?.log]);
  const wide = TW >= 640;
  const handSize = wide ? 'lg' : 'md';
  const cw = wide ? 92 : 72;
  const seed = hashStr(gameId || 'uno');

  const latest = useRef({ st, events, finished, B, T, isPlayer });
  latest.current = { st, events, finished, B, T, isPlayer };

  const flyDone = useCallback((id: string) => {
    setFlies((fs) => fs.filter((f) => f.id !== id));
    const cb = landCbs.current.get(id);
    if (cb) {
      landCbs.current.delete(id);
      cb();
    }
  }, []);

  const fly = useCallback(
    (spec: Omit<FlySpec, 'id'>) =>
      new Promise<void>((res) => {
        const id = uid();
        landCbs.current.set(id, res);
        setFlies((fs) => [...fs, { ...spec, id }]);
      }),
    []
  );

  const rectOf = useCallback((el: HTMLElement | null): BoxRect | null => {
    const root = tableRef.current;
    if (!el || !root) return null;
    const r = el.getBoundingClientRect();
    const R = root.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    return { x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height };
  }, []);

  const handTarget = useCallback(
    (side: number): BoxRect | null => {
      const isMe = side === latest.current.B;
      const rc = rectOf(isMe ? myFanRef.current : oppFanRef.current);
      if (!rc) return null;
      const w = isMe ? cw : 50;
      const h = isMe ? (cw * 136) / 92 : 74;
      const x = isMe ? rc.x + rc.w / 2 + Math.min(rc.w / 2 - w / 2, 40) : rc.x + rc.w / 2;
      return { x: x - w / 2, y: rc.y + rc.h / 2 - h / 2, w, h };
    },
    [rectOf, cw]
  );

  const addFx = useCallback((item: any, ms = 900) => {
    const id = uid();
    setFx((a) => [...a, { ...item, id }]);
    setTimeout(() => {
      if (alive.current) setFx((a) => a.filter((x) => x.id !== id));
    }, ms);
  }, []);

  const say = useCallback((text: string, ms = 1400) => {
    const k = uid();
    setCaption({ text, k });
    setTimeout(() => {
      if (alive.current) setCaption((c) => (c && c.k === k ? null : c));
    }, ms);
  }, []);

  const syncFromState = useCallback(() => {
    const L = latest.current;
    const s = L.st;
    if (!s || !s.top) return;
    const counts = s.hand_counts || [0, 0];
    setDisp({
      top: s.top,
      color: s.color,
      under: s.under || dispRef.current?.under || null,
      hand: L.isPlayer ? sortHand(s.hand) : [],
      counts: [counts[0] || 0, counts[1] || 0],
      drawCount: Number(s.draw_pile) || 0,
      turn: s.turn,
    });
  }, [setDisp]);

  const intro = useCallback(async () => {
    const L = latest.current;
    const s = L.st;
    const pairs: number[][] = Array.isArray(s.dice) && s.dice.length ? s.dice : [[6, 1]];
    const finalHand: UnoCardObj[] = L.isPlayer ? s.hand || [] : [];
    setDisp({ top: null, color: null, under: null, hand: [], counts: [0, 0], drawCount: 108, turn: null });
    for (let i = 0; i < pairs.length; i += 1) {
      const [a, b] = pairs[i];
      const last = i === pairs.length - 1;
      setDice({ a, b, rolling: true, i });
      dlSfx.diceRoll(last ? 0.7 : 0.55);
      await sleep(last ? 680 : 520);
      if (!alive.current) return;
      dlSfx.diceLand();
      setDice({ a, b, rolling: false, i, winner: last ? s.starter : null });
      await sleep(last ? 280 : 200);
    }
    setDice(null);
    dlSfx.shuffle();
    await nextFrame();
    const from = at(rectOf(drawRef.current));
    const jobs: Promise<void>[] = [];
    let mine = 0;
    for (let k = 0; k < 14; k += 1) {
      const side = k % 2;
      const isMe = side === L.B;
      const tg = handTarget(side);
      const card = isMe && L.isPlayer ? finalHand[mine] || null : null;
      if (isMe && L.isPlayer) mine += 1;
      const delay = k * 72;
      jobs.push(
        fly({ card, flip: Boolean(card), from, to: at(tg, isMe ? 0 : 180), dur: 280, delay, arc: 28 }).then(() => {
          if (!alive.current) return;
          dlSfx.cardSlide(isMe ? -0.2 : 0.2);
          setDisp((d) => {
            const counts: [number, number] = [d.counts[0], d.counts[1]];
            counts[side] += 1;
            return {
              counts,
              drawCount: Math.max(0, d.drawCount - 1),
              hand: card ? sortHand([...d.hand, card]) : d.hand,
            };
          });
        })
      );
    }
    await Promise.all(jobs);
    if (!alive.current) return;
    await fly({ card: s.top, flip: true, from, to: at(rectOf(discardRef.current), (seed % 9) - 4), dur: 280, arc: 20 });
    if (!alive.current) return;
    dlSfx.cardPlace();
    syncFromState();
  }, [setDisp, rectOf, handTarget, fly, syncFromState, seed]);

  const playGroup = useCallback(
    async (group: { events: any[] }, newCards: UnoCardObj[]) => {
      const L = latest.current;
      const evs = group.events;
      for (let i = 0; i < evs.length; i += 1) {
        const e = evs[i];
        if (!alive.current) return;
        const side = Number(e.side);
        const isMe = L.isPlayer && side === L.B;
        setDisp({ turn: side });

        if (e.t === 'draw') {
          const card = isMe ? newCards.shift() || null : null;
          const from = at(rectOf(drawRef.current));
          dlSfx.cardSlide(isMe ? -0.3 : 0.3);
          await fly({ card, flip: Boolean(card), from, to: at(handTarget(side), isMe ? 0 : 180), dur: 380, arc: 32 });
          if (!alive.current) return;
          setDisp((d) => {
            const counts: [number, number] = [d.counts[0], d.counts[1]];
            counts[side] += 1;
            return {
              counts,
              drawCount: Math.max(0, d.drawCount - 1),
              hand: card ? sortHand([...d.hand, card]) : d.hand,
            };
          });
          if (isMe) {
            const waiting = card && latest.current.st?.drawn?.id === card.id && latest.current.st.turn === side;
            say(waiting ? 'Playable card drawn — play it or keep it!' : 'You drew a card', waiting ? 1700 : 1100);
          } else {
            say('Opponent drew a card', 1000);
          }
        } else if (e.t === 'pass') {
          say(isMe ? 'You kept the card' : 'Opponent passed', 1000);
        } else if (e.t === 'play') {
          const card: UnoCardObj = e.card;
          let from: FlyPt;
          if (isMe) {
            const el = tableRef.current?.querySelector(`[data-uno-card="${card.id}"]`) as HTMLElement | null;
            from = at(rectOf(el), 0);
            setDisp((d) => ({ hand: d.hand.filter((c) => c.id !== card.id) }));
          } else {
            from = at(handTarget(side), 180);
          }
          setDisp((d) => {
            const counts: [number, number] = [d.counts[0], d.counts[1]];
            counts[side] = Math.max(0, counts[side] - 1);
            return { counts };
          });
          const rot = ((seed + UID * 7) % 21) - 10;
          dlSfx.cardSlide(isMe ? -0.2 : 0.2);
          await fly({ card, flip: !isMe, from, to: at(rectOf(discardRef.current), rot), dur: 340, arc: 44 });
          if (!alive.current) return;
          dlSfx.cardPlace();
          setDisp((d) => ({ under: d.top, top: card, topRot: rot, color: e.color || card.color }));
          const v = card.value;
          const col = UNO_COLORS[e.color] || '#fff';
          if (v === 'skip' || v === 'reverse') {
            dlSfx.skip();
            addFx({ kind: v, color: col }, 800);
            say(`${isMe ? 'You go' : 'Opponent goes'} again!`, 1000);
            await sleep(220);
          } else if (v === 'draw2' || v === 'wild4') {
            addFx({ kind: v, color: col }, 800);
          }
          if (card.color === 'wild') {
            addFx({ kind: 'wheel', color: col }, 900);
            say(`Wild Color → ${COLOR_NAME[e.color] || e.color}`, 1200);
          }
        } else if (e.t === 'penalty') {
          const n = Math.max(0, Math.min(8, Number(e.count) || 0));
          if (!n) continue;
          dlSfx.penalty(Math.min(4, n));
          const isTargetMe = L.isPlayer && side === L.B;
          const from = at(rectOf(drawRef.current));
          const jobs: Promise<void>[] = [];
          for (let k = 0; k < n; k += 1) {
            const card = isTargetMe ? newCards.shift() || null : null;
            jobs.push(
              fly({ card, flip: Boolean(card), from, to: at(handTarget(side), isTargetMe ? 0 : 180), dur: 320, delay: k * 150, arc: 28 }).then(() => {
                if (!alive.current) return;
                dlSfx.cardSlide(isTargetMe ? -0.3 : 0.3);
                setDisp((d) => {
                  const counts: [number, number] = [d.counts[0], d.counts[1]];
                  counts[side] += 1;
                  return {
                    counts,
                    drawCount: Math.max(0, d.drawCount - 1),
                    hand: card ? sortHand([...d.hand, card]) : d.hand,
                  };
                });
              })
            );
          }
          addFx({ kind: 'plus', n, side }, 900);
          await Promise.all(jobs);
        } else if (e.t === 'uno') {
          dlSfx.unoCall();
          addFx({ kind: 'uno', side }, 1150);
        }
      }
    },
    [setDisp, rectOf, handTarget, fly, addFx, say, seed]
  );

  const pumpRef = useRef<() => Promise<void>>(async () => {});
  const pump = useCallback(async () => {
    if (busy.current || seenCount.current === null) return;
    const allGroups = groupsOf(latest.current.events);
    if (seenCount.current >= allGroups.length) return;
    busy.current = true;
    setAnim(true);
    try {
      while (alive.current) {
        const gs = groupsOf(latest.current.events);
        if (seenCount.current >= gs.length) break;
        if (gs.length - seenCount.current > 3) {
          seenCount.current = gs.length;
          syncFromState();
          continue;
        }
        const g = gs[seenCount.current];
        seenCount.current += 1;
        const L = latest.current;
        const shown = new Set((dispRef.current?.hand || []).map((c) => c.id));
        const newCards = L.isPlayer ? (L.st.hand || []).filter((c: UnoCardObj) => !shown.has(c.id)) : [];
        await playGroup(g, newCards);
        if (seenCount.current >= groupsOf(latest.current.events).length) syncFromState();
      }
    } finally {
      busy.current = false;
      if (alive.current) {
        setAnim(false);
        if (seenCount.current < groupsOf(latest.current.events).length) {
          setTimeout(() => void pumpRef.current(), 0);
        }
      }
    }
  }, [playGroup, syncFromState]);
  pumpRef.current = pump;

  useEffect(() => {
    if (!game || (game.status !== 'playing' && game.status !== 'finished') || !game.state?.top) return;
    if (seenCount.current === null) {
      if (game.status === 'playing' && events.length === 0) {
        seenCount.current = 0;
        busy.current = true;
        setAnim(true);
        nextFrame()
          .then(() => intro())
          .finally(() => {
            busy.current = false;
            if (alive.current) {
              setAnim(false);
              void pumpRef.current();
            }
          });
        return;
      }
      seenCount.current = groupsOf(events).length;
      syncFromState();
      if (game.status === 'finished') setEnded(true);
      return;
    }
    void pump();
  }, [game, events, intro, syncFromState, pump]);

  useEffect(() => {
    if (!finished || ended || anim || busy.current || seenCount.current === null) return;
    if (seenCount.current < groupsOf(events).length) return;
    setEnded(true);
    syncFromState();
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
      }, 120);
    }
  }, [finished, ended, anim, events, game, isPlayer, me, syncFromState, refreshUser]);

  const pendingId: number | null = isPlayer && playing && st.turn === me ? st.drawn?.id ?? null : null;
  const canPassNow = isPlayer && playing && st.turn === me && Boolean(st.can_pass);

  useEffect(() => {
    if (picker && (!playing || st.turn !== me || picker.at !== game?.turn)) setPicker(null);
  }, [picker, playing, st.turn, me, game?.turn]);

  if (missing) {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>UNO match not found</h2>
          <Link to={UNO_PATH} className="bevel-gold dlp-wait-btn">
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
          <h2>Loading UNO table…</h2>
        </div>
      </div>
    );
  }
  if (game.status === 'waiting') {
    return (
      <div className="xg-page dlp-page">
        <DlPvpWaitingRoom kind="uno" routeBase={UNO_PATH} title="UNO 1v1" game={game} onRefresh={fetchGame} />
      </div>
    );
  }
  if (game.status === 'cancelled') {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>Match cancelled &amp; stakes refunded.</h2>
          <Link to={UNO_PATH} className="bevel-gold dlp-wait-btn">
            BACK TO LOBBY
          </Link>
        </div>
      </div>
    );
  }

  const P = [game.players?.[0], game.players?.[1]];
  const d: DispState = disp || {
    top: st.top,
    under: st.under || null,
    color: st.color,
    hand: isPlayer ? sortHand(st.hand) : [],
    counts: st.hand_counts || [0, 0],
    drawCount: st.draw_pile || 0,
    turn: st.turn,
  };
  const myTurn = isPlayer && playing && st.turn === me;
  const legal = new Set<number>(Array.isArray(st.legal) ? st.legal : []);
  const canAct = myTurn && !anim && !sending && !ended;
  const mustDraw = myTurn && Boolean(st.must_draw);
  const canDraw = myTurn && Boolean(st.can_draw);
  const canPass = canPassNow && pendingId !== null;
  const winner = finished ? game.result?.winner : null;
  const iWon = isPlayer && winner === me;
  const finalHands = finished ? st.final_hands || null : null;
  const curColor = UNO_COLORS[d.color || 'wild'] || '#937eec';

  async function act(move: 'play' | 'draw' | 'pass', cardId: number | null = null, color: string | null = null) {
    if (!canAct) return;
    setSending(cardId !== null ? cardId : move);
    dlSfx.click();
    try {
      const payload: any = { game_id: game.game_id, move };
      if (cardId !== null) payload.card = cardId;
      if (color) payload.color = color;
      const res = await apiFetch('/api/dl-pvp/uno/action', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res?.game) setGame(res.game);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setSending(null);
    }
  }

  const pickCard = (c: UnoCardObj) => {
    if (c.color === 'wild') {
      dlSfx.click();
      setPicker({ card: c.id, drawn: c.id === pendingId, at: game.turn });
      return;
    }
    void act('play', c.id);
  };

  const playDrawn = () => {
    const c = (d.hand || []).find((x) => x.id === pendingId) || (st.hand || []).find((x: any) => x.id === pendingId);
    if (c && canAct) pickCard(c);
  };

  async function rematch() {
    if (!user || rematching) return;
    setRematching(true);
    dlSfx.chip();
    try {
      const vsBot = Boolean(P[1 - (me ?? 0)]?.is_bot);
      const res = await apiFetch('/api/dl-pvp/uno/create', {
        method: 'POST',
        body: JSON.stringify({ amount: game.bet, vsBot }),
      });
      if (typeof res.balance === 'number') setBalanceLocal(res.balance);
      if (res?.game?.game_id) navigate(`${UNO_PATH}/${res.game.game_id}`);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setRematching(false);
    }
  }

  const hand = d.hand || [];
  const fanW = Math.max(220, (TW || 660) - 48);
  const overlap = hand.length > 1 ? Math.max(cw * 0.18, Math.min(cw - 12, cw - (fanW - cw) / (hand.length - 1))) : 0;
  const oppCount = d.counts[T] || 0;
  const oppShown = Math.min(oppCount, 14);
  const oppCards: UnoCardObj[] | null = finalHands ? finalHands[T] || null : null;
  const oppOverlap = oppCards && oppCards.length > 1 ? Math.max(24, Math.min(44, 50 - (fanW - 50) / (oppCards.length - 1))) : 0;

  const seat = (side: number) => {
    const p = P[side];
    const turnNow = playing && !ended && (anim ? d.turn === side : st.turn === side);
    const count = d.counts[side] || 0;
    return (
      <div className={`uno-seat ${turnNow ? 'uno-seat--turn' : ''}`}>
        <div className="uno-seat__ring">
          <Avatar username={p?.username || '?'} xp={p?.xp || 0} size={wide ? 44 : 36} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="uno-seat-name">
            <span>{p?.username || 'Player'}</span>
            {p?.is_bot && <span className="dl-bot-tag">BOT</span>}
            {me === side && <span className="dl-you-tag">YOU</span>}
          </div>
          <div className="uno-seat-meta">
            <span className={`uno-count ${count === 1 && !ended ? 'uno-count--one' : ''}`}>
              {count} card{count === 1 ? '' : 's'}
            </span>
            {turnNow && <span className="uno-turn-lbl">{me === side ? 'YOUR TURN' : 'PLAYING…'}</span>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="xg-page dlp-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/uno.svg" width={26} height={26} alt="" />
          <h1>UNO 1v1</h1>
          <span className="xg-rtp-pill">108-CARD DECK · FIRST TO 0 WINS · 1.88x</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="xg-chip">
            <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
            POT <strong className="gold">{formatGems(game.payout)}</strong>
          </span>
          <Link to={UNO_PATH} className="bevel" style={{ padding: '7px 14px', fontSize: 12, fontWeight: 800 }}>
            ← LOBBY
          </Link>
        </div>
      </div>

      <div ref={setTableEl} className="uno-table">
        <div className="uno-felt" />
        <div className="uno-table-inner">
          {/* Top opponent seat */}
          <div className="uno-top-row">
            {seat(T)}
            {fx
              .filter((f) => (f.kind === 'uno' || f.kind === 'plus') && f.side === T)
              .map((f) =>
                f.kind === 'uno' ? (
                  <div key={f.id} className="uno-shout" style={{ top: '125%' }}>
                    UNO!
                  </div>
                ) : (
                  <div key={f.id} className="uno-burst" style={{ left: '50%', top: '125%', '--uc': '#ff5141', fontSize: 44 } as React.CSSProperties}>
                    +{f.n}
                  </div>
                )
              )}
          </div>

          {/* Opponent fan */}
          <div className="uno-fan-wrap">
            <div ref={oppFanRef} style={{ minWidth: 60, minHeight: 74, display: 'flex', justifyContent: 'center' }}>
              {oppCards ? (
                <div className="uno-fan">
                  {oppCards.map((c, i) => (
                    <div
                      key={c.id}
                      className="uno-slot"
                      style={{
                        marginLeft: i ? -oppOverlap : 0,
                        transform: `rotate(${(i - (oppCards.length - 1) / 2) * 3}deg)`,
                      }}
                    >
                      <UnoCard card={c} size="sm" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="uno-fan">
                  {Array.from({ length: oppShown }, (_, i) => (
                    <div
                      key={i}
                      className="uno-slot"
                      style={{
                        marginLeft: i ? (oppShown > 9 ? -38 : -30) : 0,
                        transform: `rotate(${180 + (i - (oppShown - 1) / 2) * 3}deg) translateY(${Math.abs(i - (oppShown - 1) / 2) * 1.5}px)`,
                      }}
                    >
                      <UnoBack size="sm" />
                    </div>
                  ))}
                  {oppCount > oppShown && (
                    <span className="uno-count" style={{ alignSelf: 'center', marginLeft: 8 }}>
                      +{oppCount - oppShown}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Center Draw & Discard Piles */}
          <div className="uno-center-zone">
            {dice ? (
              <div className="uno-dice-center">
                <div className="uno-dice-row">
                  {[T, B].map((s2) => {
                    const v = s2 === 0 ? dice.a : dice.b;
                    const stt =
                      dice.rolling || dice.winner === undefined || dice.winner === null
                        ? null
                        : dice.winner === s2
                          ? 'win'
                          : 'lose';
                    return (
                      <div key={`${dice.i}-${s2}`} className="uno-dice-col">
                        <Die value={v} rolling={dice.rolling} state={stt} />
                        <span>{P[s2]?.username || 'Player'}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="uno-caption-pill">
                  {dice.winner !== undefined && dice.winner !== null
                    ? `${P[dice.winner]?.username || 'Player'} starts!`
                    : 'Rolling for first turn…'}
                </div>
              </div>
            ) : null}

            <div
              ref={drawRef}
              className={`uno-pile ${mustDraw && canDraw && canAct ? 'uno-pile--live' : ''} ${canDraw && !mustDraw && canAct ? 'uno-pile--opt' : ''}`}
              style={{
                width: wide ? 92 : 72,
                height: wide ? 136 : 106,
                display: dice ? 'none' : undefined,
              }}
              onClick={() => {
                if (canDraw && canAct) void act('draw');
              }}
              title={canDraw ? 'Draw a card' : undefined}
            >
              {[2, 1, 0].map((k) => (
                <UnoBack
                  key={k}
                  size={wide ? 'lg' : 'md'}
                  style={{ transform: `translate(${-k * 2}px, ${-k * 2}px)` }}
                />
              ))}
              <span className="uno-pile__count">{d.drawCount} LEFT</span>
            </div>

            <div className="uno-discard-wrap" style={{ display: dice ? 'none' : undefined }}>
              <div
                ref={discardRef}
                className="uno-discard"
                style={{ width: wide ? 112 : 92, height: wide ? 164 : 136, '--uc': curColor } as React.CSSProperties}
              >
                <div className="uno-discard__halo" />
                {d.under && (
                  <div className="uno-discard__under" style={{ transform: 'rotate(-7deg)', opacity: 0.85 }}>
                    <UnoCard card={d.under} size={wide ? 'xl' : 'lg'} />
                  </div>
                )}
                {d.top && (
                  <div style={{ position: 'absolute', inset: 0, transform: `rotate(${d.topRot || 0}deg)` }}>
                    <UnoCard card={d.top} size={wide ? 'xl' : 'lg'} />
                  </div>
                )}
                {fx
                  .filter((f) => !['uno', 'plus'].includes(f.kind))
                  .map((f) => {
                    if (f.kind === 'wheel') {
                      return (
                        <div key={f.id} className="uno-wheel" style={{ left: '50%', top: '50%' }}>
                          <Pinwheel size={wide ? 180 : 134} />
                        </div>
                      );
                    }
                    const sym = f.kind === 'skip' ? '⊘' : f.kind === 'reverse' ? '⇄' : f.kind === 'draw2' ? '+2' : '+4';
                    return (
                      <React.Fragment key={f.id}>
                        <span className="uno-ring" style={{ left: '50%', top: '50%', '--uc': f.color } as React.CSSProperties} />
                        <div className="uno-burst" style={{ left: '50%', top: '50%', '--uc': f.color } as React.CSSProperties}>
                          {sym}
                        </div>
                      </React.Fragment>
                    );
                  })}
              </div>
              {d.color && (
                <span className="uno-color-pill">
                  <span className="uno-color-dot" style={{ background: curColor, boxShadow: `0 0 10px ${curColor}` }} />
                  {COLOR_NAME[d.color] || d.color}
                </span>
              )}
            </div>
          </div>

          {/* Caption */}
          <div className="uno-caption-slot">
            {caption && <span className="uno-caption-pill">{caption.text}</span>}
          </div>

          {/* Player Hand Fan */}
          <div className="uno-fan-wrap" style={{ paddingTop: 12 }}>
            <div ref={myFanRef} className="uno-fan" style={{ minHeight: wide ? 136 : 106, minWidth: 120 }}>
              {isPlayer
                ? hand.map((c, i) => {
                    const playable = canAct && legal.has(c.id);
                    const drawnNow = canPass && c.id === pendingId && !anim;
                    const off = i - (hand.length - 1) / 2;
                    const tilt = Math.max(-12, Math.min(12, off * (hand.length > 10 ? 1.6 : 3)));
                    return (
                      <div
                        key={c.id}
                        className={`uno-slot ${sending === c.id ? 'uno-slot--sending' : ''}`}
                        data-uno-card={c.id}
                        style={{
                          marginLeft: i ? -overlap : 0,
                          transform: `translateY(${Math.abs(off) * (hand.length > 10 ? 1.2 : 2.4) - (playable ? 14 : 0)}px) rotate(${tilt}deg)`,
                          zIndex: i,
                        }}
                      >
                        <button
                          type="button"
                          disabled={!playable}
                          onClick={() => pickCard(c)}
                          onMouseEnter={() => playable && dlSfx.hover()}
                        >
                          <UnoCard
                            card={c}
                            size={handSize}
                            playable={playable}
                            dim={myTurn && !anim && !playable && !ended && !sending}
                          />
                        </button>
                        {drawnNow && <span className="uno-drawn-tag">NEW</span>}
                      </div>
                    );
                  })
                : Array.from({ length: Math.min(14, d.counts[B] || 0) }, (_, i) => (
                    <div key={i} className="uno-slot" style={{ marginLeft: i ? -38 : 0, transform: `rotate(${(i - 3) * 2.5}deg)` }}>
                      <UnoBack size="md" />
                    </div>
                  ))}
            </div>
          </div>

          {/* Bottom Player Seat & Draw/Pass Controls */}
          <div className="uno-bot-row">
            {seat(B)}
            {isPlayer && playing && !ended && myTurn && (
              <div className="uno-actions-wrap">
                {canPass ? (
                  <>
                    <button
                      type="button"
                      className="bevel uno-btn-action"
                      disabled={!canAct}
                      onClick={() => {
                        setPicker(null);
                        void act('pass');
                      }}
                    >
                      KEEP CARD
                    </button>
                    <button
                      type="button"
                      className="bevel-gold uno-btn-action"
                      disabled={!canAct}
                      onClick={playDrawn}
                    >
                      PLAY DRAWN CARD
                    </button>
                  </>
                ) : canDraw ? (
                  <button
                    type="button"
                    className={`${mustDraw ? 'bevel-gold' : 'bevel-purple'} uno-btn-action`}
                    disabled={!canAct}
                    onClick={() => void act('draw')}
                  >
                    {sending === 'draw' ? 'DRAWING…' : mustDraw ? 'DRAW CARD (REQUIRED)' : 'DRAW A CARD'}
                  </button>
                ) : null}
              </div>
            )}
            {fx
              .filter((f) => (f.kind === 'uno' || f.kind === 'plus') && f.side === B)
              .map((f) =>
                f.kind === 'uno' ? (
                  <div key={f.id} className="uno-shout" style={{ top: '-50%' }}>
                    UNO!
                  </div>
                ) : (
                  <div key={f.id} className="uno-burst" style={{ left: '50%', top: '-50%', '--uc': '#ff5141', fontSize: 44 } as React.CSSProperties}>
                    +{f.n}
                  </div>
                )
              )}
          </div>
        </div>

        {/* WAAPI Flying Cards Layer */}
        <div className="uno-fly-layer">
          {flies.map((f) => (
            <FlyCard key={f.id} f={f} onDone={flyDone} />
          ))}
        </div>

        {/* Wild Color Picker Modal */}
        {picker && canAct && (
          <div className="uno-picker-backdrop" onClick={() => setPicker(null)}>
            <div className="uno-picker" onClick={(e) => e.stopPropagation()}>
              <div className="uno-picker-head">
                <h3>CHOOSE WILD COLOR</h3>
                <button type="button" className="bevel" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => setPicker(null)}>
                  CANCEL
                </button>
              </div>
              <div className="uno-picker-grid">
                {PICK_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    className="uno-pick"
                    style={{ '--uc': UNO_COLORS[col] } as React.CSSProperties}
                    onClick={() => {
                      const cid = picker.card;
                      setPicker(null);
                      void act('play', cid, col);
                    }}
                  >
                    <span className="uno-pick__swatch" />
                    <span className="uno-pick__name">{COLOR_NAME[col]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Match Result Overlay */}
        {ended && winner !== null && winner !== undefined && (
          <div className="uno-end-overlay">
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
            <div className="uno-end-btns">
              {isPlayer && user && (
                <button
                  type="button"
                  className="bevel-gold"
                  style={{ padding: '10px 20px', fontSize: 13, fontWeight: 900 }}
                  disabled={rematching}
                  onClick={() => void rematch()}
                >
                  {rematching ? 'CREATING…' : '⚡ PLAY AGAIN'}
                </button>
              )}
              <Link to={UNO_PATH} className="bevel-purple" style={{ padding: '10px 18px', fontSize: 13, fontWeight: 900 }}>
                LOBBY
              </Link>
            </div>
          </div>
        )}
      </div>

      <div className="rr-fair-strip">
        <span>
          SEED HASH: <code>{String(game.server_seed_hash || '').slice(0, 28)}…</code>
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

export const UnoPage: React.FC = () => {
  const { id } = useParams();
  if (id) return <UnoMatchView gameId={id} />;
  return (
    <DlPvpLobby
      kind="uno"
      routeBase={UNO_PATH}
      title="UNO"
      subtitle="1v1 · 108-CARD DECK · 1.88x POT"
      icon="/assets/icons/uno.svg"
      rulesHint="Classic 1v1 UNO with Skip, Reverse, +2 & Wild +4. Empty your hand first to claim 1.88x Gems!"
      previewNode={
        <div className="dlp-preview-art" style={{ display: 'flex', gap: 8 }}>
          <UnoCard card={{ id: 1, color: 'red', value: '7' }} size="sm" style={{ transform: 'rotate(-10deg)' }} />
          <UnoCard card={{ id: 2, color: 'wild', value: 'wild4' }} size="sm" style={{ transform: 'translateY(-6px)' }} />
          <UnoCard card={{ id: 3, color: 'blue', value: 'reverse' }} size="sm" style={{ transform: 'rotate(10deg)' }} />
        </div>
      }
    />
  );
};

export default UnoPage;
