import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { dlSfx } from '../utils/dlSfx';
import { Avatar } from '../components/Avatar';
import { DlPvpLobby, DlPvpWaitingRoom } from '../components/DlPvpLobby';
import { LiveBetsTable } from '../components/LiveBetsTable';
import { Hand } from '../games/rps/Hand';
import './ExtraGames.css';
import './DlGames.css';

const RPS_PATH = '/rps';
const MOVES: ['rock' | 'paper' | 'scissors', string][] = [
  ['rock', 'ROCK'],
  ['paper', 'PAPER'],
  ['scissors', 'SCISSORS'],
];
const MOVE_LABEL: Record<string, string> = { rock: 'Rock', paper: 'Paper', scissors: 'Scissors' };
const BEATS: Record<string, string> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
const SLEEVES = ['#866fea', '#fca31e'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ScorePips: React.FC<{ wins: number; color: string; align?: 'start' | 'end' }> = ({
  wins,
  color,
  align = 'start',
}) => (
  <div style={{ display: 'flex', gap: 6, justifyContent: align === 'end' ? 'flex-end' : 'flex-start' }}>
    {[0, 1].map((i) => (
      <span
        key={i}
        style={{
          width: 14,
          height: 14,
          borderRadius: '50%',
          border: `2px solid ${color}`,
          background: i < wins ? color : 'transparent',
          boxShadow: i < wins ? `0 0 12px ${color}` : 'none',
          transition: 'all 0.25s ease',
        }}
      />
    ))}
  </div>
);

const RpsMatchView: React.FC<{ gameId: string }> = ({ gameId }) => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, subscribeWs, refreshUser } = useApp();

  const [game, setGame] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  const [shown, setShown] = useState<number | null>(null);
  const [phase, setPhase] = useState<{ k: 'idle' | 'pump' | 'reveal' | 'outcome'; n?: number; i?: number; rd?: any }>({ k: 'idle' });
  const [sending, setSending] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [rematching, setRematching] = useState(false);

  const animRef = useRef(false);
  const queue = useRef<number[]>([]);
  const nextIdx = useRef<number | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setShown(null);
    setPhase({ k: 'idle' });
    setEnding(false);
    setAnimating(false);
    animRef.current = false;
    queue.current = [];
    nextIdx.current = null;
    return () => {
      alive.current = false;
    };
  }, [gameId]);

  const fetchGame = useCallback(() => {
    apiFetch(`/api/dl-pvp/rps/game/${gameId}`)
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
      if (msg?.kind === 'rps' && msg?.gameId === gameId) fetchGame();
    });
  }, [subscribeWs, gameId, fetchGame]);

  const me: number | null = game?.you ?? null;
  const isPlayer = me === 0 || me === 1;
  const L = isPlayer ? me! : 0;
  const R = 1 - L;
  const st = game?.state || {};
  const rounds = useMemo(() => st.rounds || [], [st.rounds]);
  const finished = game?.status === 'finished';
  const playing = game?.status === 'playing';
  const latest = useRef({ rounds, finished });
  latest.current = { rounds, finished };

  useEffect(() => {
    if (game && shown === null) setShown(rounds.length);
  }, [game, shown, rounds.length]);

  useEffect(() => {
    if (shown === null) return;
    if (nextIdx.current === null) nextIdx.current = shown;
    while (nextIdx.current < rounds.length) {
      queue.current.push(nextIdx.current);
      nextIdx.current += 1;
    }
    if (animRef.current || !queue.current.length) return;
    const run = async () => {
      animRef.current = true;
      setAnimating(true);
      while (alive.current && queue.current.length) {
        const i = queue.current.shift()!;
        const rd = latest.current.rounds[i];
        if (!rd) continue;
        const last = i === latest.current.rounds.length - 1 && latest.current.finished;
        for (let k = 0; k < 3; k += 1) {
          setPhase({ k: 'pump', n: k, i });
          dlSfx.pump(k);
          await sleep(230);
          if (!alive.current) return;
        }
        setPhase({ k: 'reveal', i, rd });
        dlSfx.reveal();
        await sleep(240);
        if (!alive.current) return;
        setPhase({ k: 'outcome', i, rd });
        if (rd.winner === null || rd.winner === undefined) dlSfx.roundDraw();
        else if (isPlayer) (rd.winner === me ? dlSfx.roundWin : dlSfx.roundLose)();
        else dlSfx.roundWin();
        await sleep(520);
        if (!alive.current) return;
        setShown(i + 1);
        await sleep(last ? 280 : 620);
      }
      animRef.current = false;
      if (!alive.current) return;
      setPhase({ k: 'idle' });
      setAnimating(false);
    };
    void run();
  }, [rounds, shown, isPlayer, me]);

  useEffect(() => {
    if (!finished || shown === null || shown < rounds.length || animRef.current || animating || ending) return;
    setEnding(true);
    const w = game?.result?.winner;
    if (isPlayer) {
      setTimeout(() => {
        if (w === me) {
          dlSfx.win(2);
          dlSfx.coins(10, 0.2);
        } else {
          dlSfx.lose();
        }
        refreshUser();
      }, 120);
    }
  }, [finished, shown, rounds.length, ending, game, isPlayer, me, animating, refreshUser]);

  if (missing) {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>RPS match not found</h2>
          <Link to={RPS_PATH} className="bevel-gold dlp-wait-btn">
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
          <h2>Loading RPS Arena…</h2>
        </div>
      </div>
    );
  }
  if (game.status === 'waiting') {
    return (
      <div className="xg-page dlp-page">
        <DlPvpWaitingRoom kind="rps" routeBase={RPS_PATH} title="ROCK PAPER SCISSORS" game={game} onRefresh={fetchGame} />
      </div>
    );
  }
  if (game.status === 'cancelled') {
    return (
      <div className="xg-page dlp-page">
        <div className="dlp-wait-card">
          <h2>Match cancelled &amp; stakes refunded.</h2>
          <Link to={RPS_PATH} className="bevel-gold dlp-wait-btn">
            BACK TO LOBBY
          </Link>
        </div>
      </div>
    );
  }

  const pL = game.players?.[L];
  const pR = game.players?.[R];
  const done = shown === null ? rounds.length : shown;
  const score = [0, 0];
  rounds.slice(0, done).forEach((r: any) => {
    if (r.winner === 0 || r.winner === 1) score[r.winner] += 1;
  });
  const anim = phase.k !== 'idle';
  const showRd = phase.rd;
  const shapeOf = (side: number) =>
    (phase.k === 'reveal' || phase.k === 'outcome') && showRd ? showRd.moves[side] : 'rock';
  const outcomeW = phase.k === 'outcome' ? showRd?.winner : undefined;
  const picked = st.picked || {};
  const myPick = st.your_pick;
  const canPick = isPlayer && playing && !anim && !myPick && !sending;
  const roundNo = st.round || rounds.length + 1;
  const winner = finished ? game.result?.winner : null;
  const showEnd = finished && ending;
  const iWon = isPlayer && winner === me;

  async function pick(mv: 'rock' | 'paper' | 'scissors') {
    if (!canPick || sending) return;
    setSending(mv);
    dlSfx.select();
    try {
      const res = await apiFetch('/api/dl-pvp/rps/action', {
        method: 'POST',
        body: JSON.stringify({ game_id: game.game_id, move: mv }),
      });
      if (res?.game) setGame(res.game);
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
      const res = await apiFetch('/api/dl-pvp/rps/create', {
        method: 'POST',
        body: JSON.stringify({ amount: game.bet, vsBot: Boolean(pR?.is_bot) }),
      });
      if (typeof res.balance === 'number') setBalanceLocal(res.balance);
      if (res?.game?.game_id) navigate(`${RPS_PATH}/${res.game.game_id}`);
    } catch (err: any) {
      dlSfx.error();
      toast(err.message, 'error');
    } finally {
      setRematching(false);
    }
  }

  const handTransform = (s: number): React.CSSProperties => {
    const isWin = outcomeW === s;
    const isLose = outcomeW !== undefined && outcomeW !== null && outcomeW !== s;
    const dir = s === L ? 1 : -1;
    let tx = 0;
    let ty = 0;
    let rot = 0;
    let sc = 1;
    let op = 1;
    if (phase.k === 'pump') {
      ty = (phase.n ?? 0) % 2 === 0 ? -24 : -14;
      rot = -dir * 6;
    } else if (phase.k === 'reveal') {
      tx = dir * 12;
    } else if (phase.k === 'outcome') {
      if (isWin) {
        tx = dir * 32;
        sc = 1.12;
      } else if (isLose) {
        tx = -dir * 18;
        rot = -dir * 8;
        sc = 0.9;
        op = 0.52;
      }
    }
    return {
      transform: `translate(${tx}px, ${ty}px) rotate(${rot}deg) scale(${sc})`,
      opacity: op,
      transition: phase.k === 'pump' ? 'transform 0.18s ease-in-out' : 'transform 0.28s cubic-bezier(.2,1.4,.4,1), opacity 0.25s ease',
    };
  };

  return (
    <div className="xg-page dlp-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/rps.svg" width={26} height={26} alt="" />
          <h1>ROCK PAPER SCISSORS</h1>
          <span className="xg-rtp-pill">1v1 · BEST OF 3 · FIRST TO 2 WINS · 1.88x</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="xg-chip">
            <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
            POT <strong className="gold">{formatGems(game.payout)}</strong>
          </span>
          <Link to={RPS_PATH} className="bevel" style={{ padding: '7px 14px', fontSize: 12, fontWeight: 800 }}>
            ← LOBBY
          </Link>
        </div>
      </div>

      <div className="rps2-arena">
        {/* Header Scores */}
        <div className="rps2-head">
          <div className="rps2-player">
            <Avatar username={pL?.username || '?'} xp={pL?.xp || 0} size={48} />
            <div>
              <div className="rps2-pname">
                <strong>{pL?.username || 'Player'}</strong>
                {me === L && <span className="dl-you-tag">YOU</span>}
              </div>
              <div className="rps2-pmeta">
                <ScorePips wins={score[L]} color={SLEEVES[0]} />
                {playing && !anim && (
                  <span style={{ fontSize: 10, fontWeight: 900, color: picked[L] ? '#59e878' : '#8f86cc' }}>
                    {picked[L] ? '✓ READY' : 'CHOOSING…'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="rps2-scorebox">
            <span className="rps2-rlabel">{finished ? 'FINAL' : `ROUND ${roundNo}`}</span>
            <div className="rps2-scorenum">
              <span>{score[L]}</span>
              <span className="rps2-colon">:</span>
              <span>{score[R]}</span>
            </div>
            <span className="rps2-ft2">FIRST TO 2</span>
          </div>

          <div className="rps2-player rps2-player--right">
            <Avatar username={pR?.username || '?'} xp={pR?.xp || 0} size={48} />
            <div>
              <div className="rps2-pname">
                {pR?.is_bot && <span className="dl-bot-tag">BOT</span>}
                {me === R && <span className="dl-you-tag">YOU</span>}
                <strong>{pR?.username || 'Opponent'}</strong>
              </div>
              <div className="rps2-pmeta">
                {playing && !anim && (
                  <span style={{ fontSize: 10, fontWeight: 900, color: picked[R] ? '#59e878' : '#8f86cc' }}>
                    {picked[R] ? '✓ READY' : 'CHOOSING…'}
                  </span>
                )}
                <ScorePips wins={score[R]} color={SLEEVES[1]} align="end" />
              </div>
            </div>
          </div>
        </div>

        {/* Pixel Hands Duel Stage */}
        <div className="rps2-stage">
          <div className="rps2-hand-wrap" style={handTransform(L)}>
            <Hand shape={shapeOf(L)} sleeve={SLEEVES[0]} className="rps2-hand-svg" />
          </div>
          <div className="rps2-hand-wrap" style={handTransform(R)}>
            <Hand shape={shapeOf(R)} sleeve={SLEEVES[1]} mirror className="rps2-hand-svg" />
          </div>

          <div className="rps2-center-text">
            {phase.k === 'pump' ? (
              <div className="rps2-pump-pill">{['ROCK', 'PAPER', 'SCISSORS'][phase.n ?? 0]}!</div>
            ) : phase.k === 'outcome' ? (
              <div className="rps2-outcome-wrap">
                <div
                  className={`rps2-pump-pill ${
                    outcomeW === null || outcomeW === undefined
                      ? ''
                      : isPlayer
                        ? outcomeW === me
                          ? 'win'
                          : 'lose'
                        : 'gold'
                  }`}
                >
                  {outcomeW === null || outcomeW === undefined
                    ? 'DRAW!'
                    : isPlayer
                      ? outcomeW === me
                        ? 'ROUND WON!'
                        : 'ROUND LOST'
                      : `${game.players?.[outcomeW]?.username} WINS`}
                </div>
                {showRd && outcomeW !== null && outcomeW !== undefined && (
                  <span className="rps2-beat-sub">
                    {MOVE_LABEL[showRd.moves[outcomeW]]} beats {BEATS[showRd.moves[outcomeW]]}
                  </span>
                )}
              </div>
            ) : !finished ? (
              <span className="rps2-vs-bg">VS</span>
            ) : null}
          </div>
        </div>

        {/* Bottom Picker or Final Result */}
        {showEnd ? (
          <div className="rps2-end-bar">
            <h2 className={isPlayer ? (iWon ? 'win' : 'lose') : 'win'}>
              {isPlayer ? (iWon ? 'VICTORY!' : 'DEFEAT') : `${game.players?.[winner]?.username || 'Winner'} WINS!`}
            </h2>
            {isPlayer && (
              <div className="rr-end-amt" style={{ color: iWon ? '#59e878' : '#ff6b6b' }}>
                <img src="/assets/icons/coin.png" width={20} height={20} alt="" />
                <span>{iWon ? `+${formatGems(game.payout)}` : `-${formatGems(game.bet)}`}</span>
              </div>
            )}
            <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
              {isPlayer && user && (
                <button
                  type="button"
                  className="bevel-gold"
                  style={{ padding: '12px 24px', fontSize: 14, fontWeight: 900 }}
                  disabled={rematching}
                  onClick={() => void rematch()}
                >
                  {rematching ? 'STARTING…' : '⚡ PLAY AGAIN'}
                </button>
              )}
              <Link to={RPS_PATH} className="bevel-purple" style={{ padding: '12px 22px', fontSize: 14, fontWeight: 900 }}>
                BACK TO LOBBY
              </Link>
            </div>
          </div>
        ) : isPlayer ? (
          <div className="rps2-controls">
            <div className="rps2-status-line">
              {anim
                ? 'REVEALING HANDS…'
                : myPick
                  ? `LOCKED ${myPick.toUpperCase()} · WAITING FOR ${pR?.username || 'OPPONENT'}…`
                  : 'PICK YOUR MOVE FOR THIS ROUND'}
            </div>
            <div className="rps2-pick-grid">
              {MOVES.map(([k, lbl]) => {
                const chosen = myPick === k || sending === k;
                return (
                  <button
                    key={k}
                    type="button"
                    className={`rps2-pick-btn ${chosen ? 'chosen' : ''}`}
                    disabled={!canPick}
                    onClick={() => void pick(k)}
                    onMouseEnter={() => canPick && dlSfx.hover()}
                  >
                    <Hand shape={k} sleeve={chosen ? '#59e878' : '#6653b8'} className="rps2-pick-hand" />
                    <span>{lbl}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="rps2-status-line">SPECTATING LIVE MATCH</div>
        )}

        {/* Round Pills */}
        {rounds.length > 0 && (
          <div className="rps2-rounds-strip">
            {rounds.slice(0, done).map((r: any, i: number) => (
              <span
                key={i}
                className={`rps2-rpill ${
                  r.winner === null || r.winner === undefined ? 'draw' : r.winner === L ? 'left' : 'right'
                }`}
              >
                R{r.round}: {String(r.moves[L] || '?')[0].toUpperCase()} vs {String(r.moves[R] || '?')[0].toUpperCase()}
              </span>
            ))}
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

export const RpsPage: React.FC = () => {
  const { id } = useParams();
  if (id) return <RpsMatchView gameId={id} />;
  return (
    <DlPvpLobby
      kind="rps"
      routeBase={RPS_PATH}
      title="ROCK PAPER SCISSORS"
      subtitle="1v1 · BEST OF 3 · 1.88x POT"
      icon="/assets/icons/rps.svg"
      rulesHint="Pick secretly in a 1v1 Best-of-Three pixel-hand showdown. First to 2 round wins takes 1.88x Gems!"
      previewNode={
        <div className="dlp-preview-art" style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
          <Hand shape="rock" sleeve="#866fea" style={{ width: 92 }} />
          <Hand shape="scissors" sleeve="#fca31e" mirror style={{ width: 92 }} />
        </div>
      }
    />
  );
};

export default RpsPage;
