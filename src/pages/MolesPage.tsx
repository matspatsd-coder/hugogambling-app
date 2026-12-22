import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { dlSfx } from '../utils/dlSfx';
import { MoleSvg, HammerSvg } from '../games/moles/MoleArt';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';
import './DlGames.css';

const HOLES = 7;
const LEVELS = 8;
const LAYOUT = [
  [0, 1],
  [2, 3, 4],
  [5, 6],
];

function previewMult(m: number, k: number): number {
  const raw = Math.min(1000, 0.94 * Math.pow(HOLES / m, k));
  return Math.floor(raw * 100 + 1e-7) / 100;
}

function fmtMultDown(m: number): string {
  const v = Math.floor(Number(m) * 100 + 1e-7) / 100;
  if (!Number.isFinite(v)) return '0.00x';
  if (v >= 100) return `${Math.floor(v)}x`;
  return `${v.toFixed(2)}x`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface MoleScene {
  up: number[];
  mood: 'idle' | 'dizzy';
  picked: number | null;
  hit: boolean;
  miss: boolean;
  hammer: number | null;
  pop: string | null;
}

const EMPTY_SCENE: MoleScene = {
  up: [],
  mood: 'idle',
  picked: null,
  hit: false,
  miss: false,
  hammer: null,
  pop: null,
};

export const MolesPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [betStr, setBetStr] = useState('10,000');
  const [moles, setMoles] = useState(3);
  const [game, setGame] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [scene, setScene] = useState<MoleScene>(EMPTY_SCENE);
  const [recent, setRecent] = useState<Array<{ id: string; m: number; win: boolean }>>([]);
  const busyRef = useRef(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Restore active game on mount
  useEffect(() => {
    if (!user) return;
    apiFetch('/api/moles/active')
      .then((d) => {
        if (d.game && d.game.status === 'playing') {
          setGame(d.game);
          setMoles(Number(d.game.moles) || 3);
        }
      })
      .catch(() => {});
  }, [user, apiFetch]);

  const playing = game?.status === 'playing';
  const finished = game?.status === 'finished';
  const m = playing ? Number(game.moles) || moles : moles;
  const showGame = playing || (finished && Number(game.moles) === moles);
  const level = Number(game?.level) || 0;
  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const chance = (m * 100) / HOLES;
  const ladder = Array.from({ length: LEVELS }, (_, k) =>
    showGame && Array.isArray(game?.ladder) ? Number(game.ladder[k]) : previewMult(m, k + 1)
  );
  const curMult = Number(game?.multiplier) || 0;

  const runAction = useCallback(async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (err: any) {
      dlSfx.error();
      toast(err.message || 'Action failed.', 'error');
      setScene((s) => ({ ...s, hammer: null }));
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  }, [toast]);

  const start = useCallback(
    () =>
      runAction(async () => {
        if (!user) {
          setAuthModalOpen(true);
          return;
        }
        if (betAmount < 10) {
          toast('Minimum bet is 10 Gems.', 'error');
          return;
        }
        dlSfx.chip();
        const d = await apiFetch('/api/moles/start', {
          method: 'POST',
          body: JSON.stringify({ amount: betAmount, moles }),
        });
        if (typeof d.balance === 'number') setBalanceLocal(d.balance);
        setScene(EMPTY_SCENE);
        setGame(d.game);
      }),
    [runAction, user, setAuthModalOpen, betAmount, toast, apiFetch, moles, setBalanceLocal]
  );

  const pick = useCallback(
    (hole: number) =>
      runAction(async () => {
        if (!game || game.status !== 'playing') return;
        setScene({ up: [], mood: 'idle', picked: hole, hit: false, miss: false, hammer: hole, pop: null });
        dlSfx.click();
        const d = await apiFetch('/api/moles/pick', {
          method: 'POST',
          body: JSON.stringify({ game_id: game.game_id, hole, version: game.version }),
        });
        const g = d.game;
        if (!g) return;
        const act = (g.history || [])[g.history.length - 1];
        const pos: number[] = Array.isArray(act?.moles) ? act.moles.map(Number) : [];

        setScene((s) => ({ ...s, up: pos }));
        pos.forEach((p, k) => setTimeout(() => dlSfx.moleUp(p), k * 35));
        await sleep(230);
        if (!aliveRef.current) return;

        const pan = ((hole % 3) - 1) * 0.5;
        if (act?.hit) {
          dlSfx.whack(pan);
          setScene((s) => ({ ...s, hit: true, mood: 'dizzy', pop: fmtMultDown(g.multiplier) }));
          setTimeout(() => dlSfx.correct(Math.max(0, Number(g.level) - 1)), 90);
        } else {
          dlSfx.thud(pan);
          setScene((s) => ({ ...s, miss: true }));
          setTimeout(() => dlSfx.giggle(), 160);
        }

        setGame(g);
        if (typeof d.balance === 'number') setBalanceLocal(d.balance);

        if (g.status === 'finished') {
          if (g.result === 'cashout') {
            await sleep(420);
            dlSfx.win(3);
            dlSfx.coins(12);
            setRecent((r) => [{ id: g.game_id, m: g.multiplier, win: true }, ...r].slice(0, 10));
          } else {
            setTimeout(() => dlSfx.lose(), 380);
            setRecent((r) => [{ id: g.game_id, m: 0, win: false }, ...r].slice(0, 10));
          }
          await sleep(460);
          if (aliveRef.current) setScene((s) => ({ ...s, hammer: null }));
          return;
        }

        await sleep(600);
        if (!aliveRef.current) return;
        pos.forEach((p) => dlSfx.moleDown(p));
        setScene(EMPTY_SCENE);
        await sleep(140);
      }),
    [runAction, game, apiFetch, setBalanceLocal]
  );

  const cashout = useCallback(
    () =>
      runAction(async () => {
        if (!game?.can_cashout) return;
        const d = await apiFetch('/api/moles/cashout', {
          method: 'POST',
          body: JSON.stringify({ game_id: game.game_id, version: game.version }),
        });
        const g = d.game;
        if (!g) return;
        setGame(g);
        if (typeof d.balance === 'number') setBalanceLocal(d.balance);
        const x = Number(g.multiplier) || 0;
        dlSfx.win(x >= 20 ? 3 : x >= 5 ? 2 : x >= 2 ? 1 : 0);
        dlSfx.coins(Math.min(12, 3 + Math.floor(x)));
        setRecent((r) => [{ id: g.game_id, m: x, win: true }, ...r].slice(0, 10));
      }),
    [runAction, game, apiFetch, setBalanceLocal]
  );

  // Hotkeys during active round: 1-7 pick hole, R random hole, C cashout
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!playing || busy) return;
      const key = e.key.toLowerCase();
      if (/^[1-7]$/.test(key)) {
        e.preventDefault();
        void pick(Number(key) - 1);
      } else if (key === 'r') {
        e.preventDefault();
        void pick(Math.floor(Math.random() * HOLES));
      } else if (key === 'c' && game?.can_cashout) {
        e.preventDefault();
        void cashout();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing, busy, pick, cashout, game?.can_cashout]);

  const lastMoles: number[] = finished ? (game.history || []).slice(-1)[0]?.moles || [] : [];

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/moles.svg" width={26} height={26} alt="" />
          <h1>MOLES</h1>
          <span className="xg-rtp-pill">94% RTP · 7 HOLES · 8 LEVELS · UP TO 1,000x</span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      <div className="xg-layout ck-layout">
        {/* Clean HugoGambling Left Controls */}
        <div className="ck-controls">
          <div className="ck-ref-top">
            <div className="ck-ref-heading">
              <img src="/assets/icons/moles.svg" width={16} height={16} alt="" />
              <span>MOLES PER LEVEL</span>
            </div>

            <div className="ml-count-grid">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={playing || busy}
                  className={`ml-count-btn ${m === n ? 'active' : ''}`}
                  onClick={() => {
                    dlSfx.click();
                    setMoles(n);
                  }}
                >
                  {n}
                </button>
              ))}
            </div>

            <div className="ml-stat-pair">
              <div className="ml-stat-card">
                <span>HIT CHANCE</span>
                <strong>{chance.toFixed(2)}%</strong>
              </div>
              <div className="ml-stat-card">
                <span>FIRST HIT</span>
                <strong className="green">{fmtMultDown(previewMult(m, 1))}</strong>
              </div>
            </div>

            <div className="ck-ref-bet-block">
              <div className="ck-ref-bet-head">
                <span className="ck-ref-bet-lbl">Bet Amount</span>
                {user && !playing && (
                  <button
                    type="button"
                    className="ck-ref-max-link"
                    onClick={() => setBetStr(formatGemsInputDisplay(Math.floor(user.balance)))}
                  >
                    MAX: {formatGems(user.balance)}
                  </button>
                )}
              </div>
              <div className="ck-ref-input-bar">
                <div className="ck-ref-input-left">
                  <img src="/assets/icons/coin.png" width={20} height={20} alt="Gems" />
                  <input
                    value={betStr}
                    disabled={playing || busy}
                    onChange={(e) => setBetStr(e.target.value)}
                    onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 10000))}
                  />
                </div>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={playing || busy}
                  onClick={() => setBetStr(formatGemsInputDisplay(betAmount + 100_000))}
                >
                  +100K
                </button>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={playing || busy}
                  onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, Math.floor(betAmount / 2))))}
                >
                  1/2
                </button>
                <button
                  type="button"
                  className="ck-ref-seg-btn"
                  disabled={playing || busy}
                  onClick={() => setBetStr(formatGemsInputDisplay(Math.max(10, betAmount * 2)))}
                >
                  2x
                </button>
              </div>
            </div>
          </div>

          <div className="ck-ref-bottom">
            {playing ? (
              <>
                <button
                  type="button"
                  className="ck-ref-cta cashout"
                  disabled={!game?.can_cashout || busy}
                  onClick={() => void cashout()}
                >
                  {game?.can_cashout ? `CASH OUT · ${formatGems(game.payout_if_cashout)}` : 'HIT 1 MOLE TO CASH OUT'}
                </button>
                <button
                  type="button"
                  className="ck-ref-cta bet"
                  style={{ height: 44 }}
                  disabled={busy}
                  onClick={() => void pick(Math.floor(Math.random() * HOLES))}
                >
                  🎲 RANDOM HOLE (R)
                </button>
              </>
            ) : (
              <button type="button" className="ck-ref-cta primary" disabled={busy} onClick={() => void start()}>
                {finished ? 'PLAY AGAIN' : 'START GAME'}
              </button>
            )}
          </div>
        </div>

        {/* Right 7-Hole Pixel Meadow Stage */}
        <div className="xg-stage ml-stage">
          <div className="xg-stage-header" style={{ marginBottom: 0 }}>
            <div className="xg-stage-pills">
              <span className="xg-chip">
                LEVEL <strong>{level} / {LEVELS}</strong>
              </span>
              <span className="xg-chip">
                MULTIPLIER <strong className="gold">{fmtMultDown(curMult > 0 ? curMult : 1)}</strong>
              </span>
            </div>
            <div className="ml-recent-strip">
              {recent.slice(0, 6).map((r) => (
                <span key={r.id} className={`ml-rec-pill ${r.win ? 'win' : 'lose'}`}>
                  {r.win ? fmtMultDown(r.m) : '0x'}
                </span>
              ))}
            </div>
          </div>

          {/* 8-Level Multiplier Ladder */}
          <div className="ml-ladder-box">
            <div className="ml-ladder">
              {ladder.map((x, k) => {
                const done = showGame && k < level;
                const next = playing && k === level;
                const bust = showGame && finished && game.result === 'lose' && k === level;
                return (
                  <span
                    key={k}
                    className={`ml-step ${done ? 'ml-step--done' : ''} ${next ? 'ml-step--next' : ''} ${
                      bust ? 'ml-step--bust' : ''
                    }`}
                  >
                    <span className="ml-step__lvl">L{k + 1}</span>
                    <span className="ml-step__x">{fmtMultDown(x)}</span>
                  </span>
                );
              })}
            </div>
          </div>

          {/* 2-3-2 Seven Holes Field */}
          <div className="ml-field-box">
            <div className={`ml-field ${playing && !busy ? 'ml-field--live' : ''}`}>
              {LAYOUT.map((row, r) => (
                <div key={r} className="ml-row">
                  {row.map((i) => {
                    const isUp = scene.up.includes(i) || lastMoles.includes(i);
                    const isHit = scene.hit && scene.picked === i;
                    const isMiss = scene.miss && scene.picked === i;
                    const hasHammer = scene.hammer === i;
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={!playing || busy}
                        className={`ml-hole ${scene.picked === i ? 'ml-hole--picked' : ''} ${
                          isHit ? 'ml-hole--hit' : ''
                        } ${isMiss ? 'ml-hole--miss' : ''}`}
                        onClick={() => void pick(i)}
                        onMouseEnter={() => {
                          if (playing && !busy) dlSfx.hover();
                        }}
                      >
                        <span className="ml-hole__back" />
                        <span className="ml-hole__clip">
                          <span
                            className={`ml-mole ${isUp ? 'ml-mole--up' : ''}`}
                            style={{ transitionDelay: isUp ? `${(i % 3) * 35}ms` : '0ms' }}
                          >
                            <MoleSvg mood={isHit ? 'dizzy' : 'idle'} className="ml-svg-full" />
                          </span>
                        </span>
                        <span className="ml-hole__front" />
                        {isHit && (
                          <span className="ml-stars">
                            <i />
                            <i />
                            <i />
                          </span>
                        )}
                        {isMiss && (
                          <span className="ml-dust">
                            <i />
                            <i />
                            <i />
                            <i />
                          </span>
                        )}
                        {hasHammer && (
                          <span className="ml-hammer">
                            <HammerSvg className="ml-svg-full" />
                          </span>
                        )}
                        {isHit && scene.pop && <span className="ml-pop">{scene.pop}</span>}
                        <span className="ml-hole__key">{i + 1}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Outcome / Live Multiplier Footer */}
          <div className="ml-status-footer">
            {finished ? (
              game.result === 'lose' ? (
                <div className="ml-res-pill lose">MISSED — BETTER LUCK NEXT ROUND!</div>
              ) : (
                <div className="ml-res-pill win">
                  <span>CASHED OUT AT {fmtMultDown(game.multiplier)} · </span>
                  <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
                  <strong>+{formatGems(game.payout)} GEMS</strong>
                </div>
              )
            ) : (
              <span className="ml-hotkey-hint">HOTKEYS: 1–7 WHACK HOLE · R RANDOM · C CASH OUT</span>
            )}
          </div>
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
