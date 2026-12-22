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
  dir: number;
  hand: UnoCardObj[];
  counts: number[];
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
  const seatCardRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const [disp, setDispState] = useState<DispState | null>(null);
  const dispRef = useRef<DispState | null>(null);
  const setDisp = useCallback((p: Partial<DispState> | ((d: DispState) => Partial<DispState>)) => {
    const cur: DispState = dispRef.current || {
      top: null,
      under: null,
      color: null,
      dir: 1,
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

  const P: any[] = useMemo(() => (Array.isArray(game?.players) ? game.players : []), [game?.players]);
  const playerCount = Math.max(2, P.length || game?.max_players || 2);
  const isMulti = playerCount > 2;
  const me: number | null = game?.you ?? null;
  const isPlayer = me !== null && me >= 0 && me < playerCount;
  const B = isPlayer ? me : 0;
  const T = (B + 1) % playerCount;
  const oppOrder = useMemo(
    () => Array.from({ length: Math.max(1, playerCount - 1) }, (_, i) => (B + 1 + i) % playerCount),
    [B, playerCount]
  );
  const st = useMemo(() => game?.state || {}, [game?.state]);
  const playing = game?.status === 'playing';
  const finished = game?.status === 'finished';
  const events = useMemo(() => playEvents(game?.log), [game?.log]);
  const wide = TW >= 640;
  const handSize = isMulti ? 'md' : wide ? 'lg' : 'md';
  const cw = isMulti ? 72 : wide ? 92 : 72;
  const seed = hashStr(gameId || 'uno');

  const latest = useRef({ st, events, finished, B, T, isPlayer, P, playerCount, isMulti });
  latest.current = { st, events, finished, B, T, isPlayer, P, playerCount, isMulti };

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
      const L = latest.current;
      const isMe = side === L.B;
      const el = isMe ? myFanRef.current : L.isMulti ? seatCardRefs.current[side] || null : oppFanRef.current;
      const rc = rectOf(el);
      if (!rc) return null;
      const w = isMe ? cw : L.isMulti ? 42 : 50;
      const h = isMe ? (cw * 136) / 92 : L.isMulti ? 62 : 74;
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
    const rawCounts: number[] = Array.isArray(s.hand_counts) ? s.hand_counts : [];
    const counts = Array.from({ length: L.playerCount }, (_, i) => Number(rawCounts[i] || 0));
    setDisp({
      top: s.top,
      color: s.color,
      dir: s.dir === -1 ? -1 : 1,
      under: s.under || dispRef.current?.under || null,
      hand: L.isPlayer ? sortHand(s.hand) : [],
      counts,
      drawCount: Number(s.draw_pile) || 0,
      turn: s.turn,
    });
  }, [setDisp]);

  const intro = useCallback(async () => {
    const L = latest.current;
    const s = L.st;
    const n = L.playerCount;
    const finalHand: UnoCardObj[] = L.isPlayer ? s.hand || [] : [];
    const zeroCounts = Array.from({ length: n }, () => 0);
    setDisp({ top: null, color: null, dir: 1, under: null, hand: [], counts: zeroCounts, drawCount: 108, turn: null });

    if (!L.isMulti) {
      const pairs: number[][] = Array.isArray(s.dice) && s.dice.length ? s.dice : [[6, 1]];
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
              const counts = d.counts.slice();
              counts[side] = (counts[side] || 0) + 1;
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
    } else {
      const starterName = L.P[s.starter]?.username || `Seat #${(s.starter ?? 0) + 1}`;
      say(`⚡ ${n}-Player Table · ${starterName} starts!`, 1400);
      dlSfx.shuffle();
      await nextFrame();
      const from = at(rectOf(drawRef.current));
      const jobs: Promise<void>[] = [];
      // Deal 7 crisp visual cards to YOU + 2 rapid fanned waves to each opponent (keeps 10P deal silky 60fps!)
      let step = 0;
      const myCount = L.isPlayer ? finalHand.length : 0;
      for (let cIdx = 0; cIdx < myCount; cIdx += 1) {
        const card = finalHand[cIdx];
        const delay = step * 48;
        step += 1;
        jobs.push(
          fly({ card, flip: true, from, to: at(handTarget(L.B), 0), dur: 240, delay, arc: 24 }).then(() => {
            if (!alive.current) return;
            dlSfx.cardSlide(-0.2);
            setDisp((d) => {
              const counts = d.counts.slice();
              counts[L.B] = (counts[L.B] || 0) + 1;
              return {
                counts,
                drawCount: Math.max(0, d.drawCount - 1),
                hand: sortHand([...d.hand, card]),
              };
            });
          })
        );
      }
      for (let wave = 0; wave < 2; wave += 1) {
        for (let sIdx = 0; sIdx < n; sIdx += 1) {
          if (L.isPlayer && sIdx === L.B) continue;
          const delay = 80 + wave * 180 + sIdx * 28;
          const addCards = wave === 0 ? 3 : 4;
          jobs.push(
            fly({ card: null, flip: false, from, to: at(handTarget(sIdx), 180), dur: 220, delay, arc: 22 }).then(() => {
              if (!alive.current) return;
              if (wave === 0) dlSfx.cardSlide(0.2);
              setDisp((d) => {
                const counts = d.counts.slice();
                counts[sIdx] = Math.min(7, (counts[sIdx] || 0) + addCards);
                return {
                  counts,
                  drawCount: Math.max(0, d.drawCount - addCards),
                };
              });
            })
          );
        }
      }
      await Promise.all(jobs);
    }

    if (!alive.current) return;
    await fly({ card: s.top, flip: true, from: at(rectOf(drawRef.current)), to: at(rectOf(discardRef.current), (seed % 9) - 4), dur: 260, arc: 20 });
    if (!alive.current) return;
    dlSfx.cardPlace();
    syncFromState();
  }, [setDisp, rectOf, handTarget, fly, syncFromState, say, seed]);

  const playGroup = useCallback(
    async (group: { events: any[] }, newCards: UnoCardObj[]) => {
      const L = latest.current;
      const evs = group.events;
      const fast = L.isMulti;
      const ultraFast = L.playerCount >= 7;
      const nameOf = (sIdx: number) =>
        L.isPlayer && sIdx === L.B ? 'You' : L.P[sIdx]?.username || `Seat #${sIdx + 1}`;

      for (let i = 0; i < evs.length; i += 1) {
        const e = evs[i];
        if (!alive.current) return;
        const side = Number(e.side);
        const isMe = L.isPlayer && side === L.B;
        const actor = nameOf(side);
        setDisp({ turn: side });

        if (e.t === 'draw') {
          const card = isMe ? newCards.shift() || null : null;
          const from = at(rectOf(drawRef.current));
          dlSfx.cardSlide(isMe ? -0.3 : 0.3);
          await fly({ card, flip: Boolean(card), from, to: at(handTarget(side), isMe ? 0 : 180), dur: ultraFast ? 170 : fast ? 230 : 380, arc: 28 });
          if (!alive.current) return;
          setDisp((d) => {
            const counts = d.counts.slice();
            counts[side] = (counts[side] || 0) + 1;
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
            say(`${actor} drew a card`, fast ? 800 : 1000);
          }
        } else if (e.t === 'pass') {
          say(isMe ? 'You kept the card' : `${actor} kept card`, 900);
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
            const counts = d.counts.slice();
            counts[side] = Math.max(0, (counts[side] || 0) - 1);
            return { counts };
          });
          const rot = ((seed + UID * 7) % 21) - 10;
          dlSfx.cardSlide(isMe ? -0.2 : 0.2);
          await fly({ card, flip: !isMe, from, to: at(rectOf(discardRef.current), rot), dur: ultraFast ? 165 : fast ? 220 : 340, arc: 38 });
          if (!alive.current) return;
          dlSfx.cardPlace();
          setDisp((d) => ({
            under: d.top,
            top: card,
            topRot: rot,
            color: e.color || card.color,
            dir: e.dir === -1 ? -1 : e.dir === 1 ? 1 : d.dir,
          }));
          const v = card.value;
          const col = UNO_COLORS[e.color] || '#fff';
          if (v === 'reverse') {
            dlSfx.skip();
            addFx({ kind: 'reverse', color: col }, 750);
            if (L.playerCount === 2) {
              say(`${isMe ? 'You go' : `${actor} goes`} again!`, 950);
            } else {
              say(`${actor} reversed → ${e.dir === -1 ? '↺ Counter-Clockwise' : '↻ Clockwise'}!`, 1100);
            }
            await sleep(ultraFast ? 60 : fast ? 120 : 220);
          } else if (v === 'skip') {
            dlSfx.skip();
            addFx({ kind: 'skip', color: col }, 750);
            if (typeof e.skipped === 'number') {
              addFx({ kind: 'skipped', side: e.skipped }, 900);
              say(`${nameOf(e.skipped)} skipped!`, 950);
            } else {
              say(`${isMe ? 'You go' : `${actor} goes`} again!`, 950);
            }
            await sleep(ultraFast ? 60 : fast ? 120 : 220);
          } else if (v === 'draw2' || v === 'wild4') {
            addFx({ kind: v, color: col }, 750);
          }
          if (card.color === 'wild') {
            addFx({ kind: 'wheel', color: col }, 850);
            say(`${actor} chose ${COLOR_NAME[e.color] || e.color}`, 1050);
          }
        } else if (e.t === 'penalty') {
          const nPen = Math.max(0, Math.min(8, Number(e.count) || 0));
          if (!nPen) continue;
          dlSfx.penalty(Math.min(4, nPen));
          const isTargetMe = L.isPlayer && side === L.B;
          const from = at(rectOf(drawRef.current));
          const jobs: Promise<void>[] = [];
          for (let k = 0; k < nPen; k += 1) {
            const card = isTargetMe ? newCards.shift() || null : null;
            jobs.push(
              fly({
                card,
                flip: Boolean(card),
                from,
                to: at(handTarget(side), isTargetMe ? 0 : 180),
                dur: ultraFast ? 160 : fast ? 210 : 320,
                delay: k * (ultraFast ? 55 : fast ? 85 : 150),
                arc: 24,
              }).then(() => {
                if (!alive.current) return;
                dlSfx.cardSlide(isTargetMe ? -0.3 : 0.3);
                setDisp((d) => {
                  const counts = d.counts.slice();
                  counts[side] = (counts[side] || 0) + 1;
                  return {
                    counts,
                    drawCount: Math.max(0, d.drawCount - 1),
                    hand: card ? sortHand([...d.hand, card]) : d.hand,
                  };
                });
              })
            );
          }
          addFx({ kind: 'plus', n: nPen, side }, 900);
          say(`${nameOf(side)} draws +${nPen}!`, 950);
          await Promise.all(jobs);
        } else if (e.t === 'uno') {
          dlSfx.unoCall();
          addFx({ kind: 'uno', side }, 1150);
          say(`🔥 ${actor} shouted UNO!`, 1150);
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
        const maxBacklog = latest.current.isMulti ? 6 : 3;
        if (gs.length - seenCount.current > maxBacklog) {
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
        <DlPvpWaitingRoom
          kind="uno"
          routeBase={UNO_PATH}
          title={playerCount > 2 ? `UNO (${playerCount}P)` : 'UNO'}
          game={game}
          onRefresh={fetchGame}
        />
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

  const d: DispState = disp || {
    top: st.top,
    under: st.under || null,
    color: st.color,
    dir: st.dir === -1 ? -1 : 1,
    hand: isPlayer ? sortHand(st.hand) : [],
    counts: Array.isArray(st.hand_counts) ? st.hand_counts : Array.from({ length: playerCount }, () => 0),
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
  const curDir = d.dir === -1 ? -1 : 1;
  const activeTurn = anim ? d.turn : st.turn;
  const nextSeatIdx =
    activeTurn !== null && activeTurn !== undefined
      ? (((activeTurn + curDir) % playerCount) + playerCount) % playerCount
      : null;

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
      const hasAnyBot = P.some((pl) => pl?.is_bot);
      const res = await apiFetch('/api/dl-pvp/uno/create', {
        method: 'POST',
        body: JSON.stringify({ amount: game.bet, maxPlayers: playerCount, vsBot: hasAnyBot }),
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
  const oppCards: UnoCardObj[] | null = !isMulti && finalHands ? finalHands[T] || null : null;
  const oppOverlap = oppCards && oppCards.length > 1 ? Math.max(24, Math.min(44, 50 - (fanW - 50) / (oppCards.length - 1))) : 0;

  const seat = (side: number) => {
    const p = P[side];
    const turnNow = playing && !ended && activeTurn === side;
    const count = d.counts[side] || 0;
    return (
      <div className={`uno-seat ${turnNow ? 'uno-seat--turn' : ''}`}>
        <div className="uno-seat__ring">
          <Avatar username={p?.username || '?'} xp={p?.xp || 0} size={wide ? 44 : 36} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="uno-seat-name">
            <span>{p?.username || `Player #${side + 1}`}</span>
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
          <h1>{isMulti ? `UNO · ${playerCount} PLAYERS` : 'UNO'}</h1>
          <span className="xg-rtp-pill">
            {playerCount}P · FIRST TO 0 WINS ALL · {playerCount}x POT
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="xg-chip">
            <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
            WINNER TAKES ALL <strong className="gold">{formatGems(game.payout)}</strong>
          </span>
          <Link to={UNO_PATH} className="bevel" style={{ padding: '7px 14px', fontSize: 12, fontWeight: 800 }}>
            ← LOBBY
          </Link>
        </div>
      </div>

      <div ref={setTableEl} className={`uno-table ${isMulti ? 'uno-table--multi' : ''}`}>
        <div className="uno-felt" />
        <div className="uno-table-inner">
          {isMulti ? (
            /* 3–10 Player Opponents Ring Grid (Clockwise Turn Order) */
            <div className="uno-opps-grid">
              {oppOrder.map((side) => {
                const p = P[side];
                const count = d.counts[side] || 0;
                const turnNow = playing && !ended && activeTurn === side;
                const isNext = playing && !ended && nextSeatIdx === side && !turnNow;
                const isWinSeat = ended && winner === side;
                const miniBacks = Math.min(4, count);
                const seatFx = fx.filter((f) => ['uno', 'plus', 'skipped'].includes(f.kind) && f.side === side);
                return (
                  <div
                    key={side}
                    ref={(el) => {
                      seatCardRefs.current[side] = el;
                    }}
                    className={`uno-opp-card ${turnNow ? 'is-turn' : ''} ${isNext ? 'is-next' : ''} ${isWinSeat ? 'is-winner' : ''}`}
                  >
                    <div className="uno-opp-top">
                      <div className="uno-opp-avatar-ring">
                        <Avatar username={p?.username || '?'} xp={p?.xp || 0} size={28} />
                      </div>
                      <div className="uno-opp-info">
                        <div className="uno-opp-name">
                          <span className="uno-opp-seat-num">#{side + 1}</span>
                          <span className="uno-opp-uname" title={p?.username || `Seat #${side + 1}`}>
                            {p?.username || `Seat #${side + 1}`}
                          </span>
                          {p?.is_bot && <span className="dl-bot-tag uno-opp-bot">BOT</span>}
                        </div>
                        <div className="uno-opp-sub">
                          <span className={`uno-count ${count === 1 && !ended ? 'uno-count--one' : ''}`}>
                            {isWinSeat ? '🏆 WIN' : count === 1 && !ended ? '1 · UNO!' : `${count}c`}
                          </span>
                          <div className="uno-opp-mini-cards" aria-hidden="true">
                            {Array.from({ length: miniBacks }, (_, k) => (
                              <span key={k} className="uno-mini-back" style={{ marginLeft: k ? -8 : 0 }} />
                            ))}
                          </div>
                          {turnNow && <span className="uno-turn-lbl">TURN</span>}
                          {isNext && <span className="uno-next-lbl">NEXT</span>}
                        </div>
                      </div>
                    </div>
                    {seatFx.map((f) =>
                      f.kind === 'uno' ? (
                        <div key={f.id} className="uno-shout uno-shout--sm">
                          UNO!
                        </div>
                      ) : f.kind === 'skipped' ? (
                        <div key={f.id} className="uno-burst uno-burst--sm" style={{ '--uc': '#fca31e' } as React.CSSProperties}>
                          ⊘
                        </div>
                      ) : (
                        <div key={f.id} className="uno-burst uno-burst--sm" style={{ '--uc': '#ff5141' } as React.CSSProperties}>
                          +{f.n}
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              {/* Classic 1v1 Top Opponent Seat */}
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

              {/* Classic 1v1 Opponent Fan */}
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
            </>
          )}

          {isMulti && playing && !ended && (
            <div className="uno-dir-bar">
              <span className={`uno-dir-pill ${curDir === -1 ? 'rev' : ''}`}>
                <i className="uno-dir-arrow">{curDir === -1 ? '↺' : '↻'}</i>
                {curDir === -1 ? 'COUNTER-CLOCKWISE' : 'CLOCKWISE'}
              </span>
              {activeTurn !== null && activeTurn !== undefined && (
                <span className="uno-dir-turn">
                  NOW: <strong>{activeTurn === me ? 'YOU' : P[activeTurn]?.username || `Seat #${activeTurn + 1}`}</strong>
                  {nextSeatIdx !== null && (
                    <>
                      {' '}· NEXT: <span>{nextSeatIdx === me ? 'YOU' : P[nextSeatIdx]?.username || `Seat #${nextSeatIdx + 1}`}</span>
                    </>
                  )}
                </span>
              )}
            </div>
          )}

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
                width: isMulti || !wide ? 72 : 92,
                height: isMulti || !wide ? 106 : 136,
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
                  size={isMulti || !wide ? 'md' : 'lg'}
                  style={{ transform: `translate(${-k * 2}px, ${-k * 2}px)` }}
                />
              ))}
              <span className="uno-pile__count">{d.drawCount} LEFT</span>
            </div>

            <div className="uno-discard-wrap" style={{ display: dice ? 'none' : undefined }}>
              <div
                ref={discardRef}
                className="uno-discard"
                style={{ width: isMulti || !wide ? 92 : 112, height: isMulti || !wide ? 136 : 164, '--uc': curColor } as React.CSSProperties}
              >
                <div className="uno-discard__halo" />
                {d.under && (
                  <div className="uno-discard__under" style={{ transform: 'rotate(-7deg)', opacity: 0.85 }}>
                    <UnoCard card={d.under} size={isMulti || !wide ? 'lg' : 'xl'} />
                  </div>
                )}
                {d.top && (
                  <div style={{ position: 'absolute', inset: 0, transform: `rotate(${d.topRot || 0}deg)` }}>
                    <UnoCard card={d.top} size={isMulti || !wide ? 'lg' : 'xl'} />
                  </div>
                )}
                {fx
                  .filter((f) => !['uno', 'plus', 'skipped'].includes(f.kind))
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
          <div className="uno-fan-wrap" style={{ paddingTop: isMulti ? 4 : 12 }}>
            <div ref={myFanRef} className="uno-fan" style={{ minHeight: isMulti || !wide ? 106 : 136, minWidth: 120 }}>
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
              .filter((f) => ['uno', 'plus', 'skipped'].includes(f.kind) && f.side === B)
              .map((f) =>
                f.kind === 'uno' ? (
                  <div key={f.id} className="uno-shout" style={{ top: '-50%' }}>
                    UNO!
                  </div>
                ) : f.kind === 'skipped' ? (
                  <div key={f.id} className="uno-burst" style={{ left: '50%', top: '-50%', '--uc': '#fca31e', fontSize: 44 } as React.CSSProperties}>
                    ⊘ SKIPPED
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
                <h2 className={iWon ? 'win' : 'lose'}>
                  {iWon ? '🏆 YOU WIN ALL!' : `${P[winner]?.username || 'Opponent'} WINS ALL!`}
                </h2>
                <div className="uno-end-sub">
                  {iWon
                    ? `You emptied your hand first and took the entire ${playerCount}-player pot!`
                    : `${P[winner]?.username || 'Winner'} claimed the full ${formatGems(game.payout)} Gems pot (${playerCount}P)`}
                </div>
                <div className="rr-end-amt" style={{ color: iWon ? '#59e878' : '#ff6b6b' }}>
                  <img src="/assets/icons/coin.png" width={20} height={20} alt="" />
                  <span>{iWon ? `+${formatGems(game.payout)}` : `-${formatGems(game.bet)}`}</span>
                </div>
              </>
            ) : (
              <>
                <h2 className="win">🏆 {P[winner]?.username || 'Winner'} WINS ALL!</h2>
                <div className="rr-end-amt" style={{ color: '#fca31e' }}>
                  <img src="/assets/icons/coin.png" width={20} height={20} alt="" />
                  <span>+{formatGems(game.payout)} GEMS</span>
                </div>
              </>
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
                  {rematching ? 'CREATING…' : `⚡ PLAY AGAIN (${playerCount}P)`}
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
          {playerCount} Players · Stake: <strong className="white">{formatGems(game.bet)}</strong> · Winner Takes All:{' '}
          <strong className="gold">{formatGems(game.payout)} Gems ({playerCount}x)</strong>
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
      subtitle="2–10 PLAYERS & BOTS · WINNER TAKES ALL"
      icon="/assets/icons/uno.svg"
      maxSelectablePlayers={10}
      winnerTakesAll
      rulesHint="Play UNO with 2 to 10 players or bots (e.g. 2 players + 8 bots). Classic Skip, Reverse, +2 & Wild +4 — first to 0 cards takes 100% of the entire table pot!"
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
