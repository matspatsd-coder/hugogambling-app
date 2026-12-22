import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound } from '../utils/sound';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';

type Risk = 'easy' | 'medium' | 'hard';
const STEP: Record<Risk, number> = { easy: 1.5, medium: 2, hard: 3 };
const TILES_PER_ROW: Record<Risk, number> = { easy: 3, medium: 2, hard: 3 };

function getTowersMult(risk: Risk, floor: number): number {
  if (floor < 1) return 1;
  return Math.round(0.9 * Math.pow(STEP[risk], floor) * 100) / 100;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const TowersPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [modeTab, setModeTab] = useState<'manual' | 'auto'>('manual');
  const [betStr, setBetStr] = useState('1,000');
  const [risk, setRisk] = useState<Risk>('easy');
  const [game, setGame] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [boardShake, setBoardShake] = useState(false);
  const [burstKey, setBurstKey] = useState<{ row: number; tile: number; type: 'gem' | 'mine'; id: number } | null>(null);
  const [winPopup, setWinPopup] = useState<{ mult: number; payout: number; kicker: string } | null>(null);

  // Auto-path state
  const [autoPath, setAutoPath] = useState<number[]>([0, 1, 0]);
  const [autoBets, setAutoBets] = useState('10');
  const [autoRunning, setAutoRunning] = useState(false);
  const autoStopRef = useRef(false);

  useEffect(() => {
    if (!user) return;
    apiFetch('/api/towers/active')
      .then((d) => {
        if (d.game && d.game.state === 'created') {
          setGame(d.game);
          setRisk(d.game.risk);
        }
      })
      .catch(() => {});
  }, [user, apiFetch]);

  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const isActive = Boolean(game && game.state === 'created');
  const activeRisk: Risk = isActive ? game.risk : risk;
  const cols = TILES_PER_ROW[activeRisk];
  const revealed: any[] = game?.revealed || [];
  const clearedCount = revealed.length;
  const activeFloor = isActive ? clearedCount : -1;

  const triggerBurst = (row: number, tile: number, type: 'gem' | 'mine') => {
    const id = Date.now() + Math.random();
    setBurstKey({ row, tile, type, id });
    window.setTimeout(() => {
      setBurstKey((cur) => (cur?.id === id ? null : cur));
    }, 900);
  };

  async function startGame(overrideBet?: number): Promise<any> {
    if (!user) {
      setAuthModalOpen(true);
      return null;
    }
    const amt = overrideBet ?? betAmount;
    if (amt < 1) {
      toast('Enter a valid bet amount.', 'error');
      return null;
    }
    setBusy(true);
    setWinPopup(null);
    try {
      const d = await apiFetch('/api/towers/start', {
        method: 'POST',
        body: JSON.stringify({ amount: amt, risk }),
      });
      setGame(d.game);
      setBalanceLocal(d.balance);
      playSound('click', 0.45);
      return d.game;
    } catch (err: any) {
      toast(err.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function revealTile(row: number, tile: number): Promise<any> {
    if (!isActive || row !== activeFloor || busy) return null;
    setBusy(true);
    try {
      const d = await apiFetch('/api/towers/reveal', {
        method: 'POST',
        body: JSON.stringify({ tile }),
      });
      setGame(d.game);
      setBalanceLocal(d.balance);
      if (d.outcome === 'lose') {
        playSound('dp_explosion', 0.75);
        triggerBurst(row, tile, 'mine');
        setBoardShake(true);
        window.setTimeout(() => setBoardShake(false), 550);
      } else {
        playSound('dp_success', 0.65);
        triggerBurst(row, tile, 'gem');
        if (d.outcome === 'top') {
          playSound('dp_cash', 0.8);
          setWinPopup({ mult: d.game.currentMulti, payout: d.game.payout, kicker: 'TOP OF THE TOWER!' });
        }
      }
      return d;
    } catch (err: any) {
      toast(err.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function cashoutGame(): Promise<any> {
    if (!isActive || clearedCount < 1 || busy) return null;
    setBusy(true);
    try {
      const d = await apiFetch('/api/towers/cashout', { method: 'POST' });
      setGame(d.game);
      setBalanceLocal(d.balance);
      playSound('dp_cash', 0.8);
      setWinPopup({ mult: d.multiplier, payout: d.payout, kicker: 'CASHED OUT!' });
      return d;
    } catch (err: any) {
      toast(err.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  }

  function pickRandomTile() {
    if (!isActive || busy) return;
    const t = Math.floor(Math.random() * cols);
    void revealTile(activeFloor, t);
  }

  function toggleAutoPathTile(row: number, tile: number) {
    if (isActive || autoRunning) return;
    setAutoPath((prev) => {
      const next = [...prev];
      if (row < next.length && next[row] === tile) {
        return next.slice(0, row);
      }
      if (row <= next.length) {
        next[row] = tile;
        return next.slice(0, row + 1);
      }
      // Fill intermediate rows with tile 0 if jumping ahead
      while (next.length < row) next.push(0);
      next.push(tile);
      return next;
    });
    playSound('click', 0.3);
  }

  const runAutoLoop = useCallback(async () => {
    if (!user) return setAuthModalOpen(true);
    if (autoPath.length === 0) return toast('Click tiles on floors 1..N to set your Auto-Path first!', 'error');
    const maxRuns = Math.max(0, Math.floor(Number(autoBets) || 0));
    setAutoRunning(true);
    autoStopRef.current = false;
    let count = 0;

    while (!autoStopRef.current && (maxRuns === 0 || count < maxRuns)) {
      count += 1;
      const started = await startGame();
      if (!started) break;
      let lost = false;
      for (let r = 0; r < autoPath.length; r++) {
        if (autoStopRef.current) break;
        await sleep(240);
        const tileIdx = Math.min(autoPath[r], TILES_PER_ROW[risk] - 1);
        const res = await apiFetch('/api/towers/reveal', {
          method: 'POST',
          body: JSON.stringify({ tile: tileIdx }),
        }).catch(() => null);
        if (!res) {
          lost = true;
          break;
        }
        setGame(res.game);
        setBalanceLocal(res.balance);
        if (res.outcome === 'lose') {
          playSound('dp_explosion', 0.65);
          triggerBurst(r, tileIdx, 'mine');
          setBoardShake(true);
          window.setTimeout(() => setBoardShake(false), 500);
          lost = true;
          break;
        }
        playSound('dp_success', 0.55);
        triggerBurst(r, tileIdx, 'gem');
        if (res.outcome === 'top') {
          playSound('dp_cash', 0.75);
          setWinPopup({ mult: res.game.currentMulti, payout: res.game.payout, kicker: 'TOP OF THE TOWER!' });
          lost = true; // already completed
          break;
        }
      }
      if (!lost && !autoStopRef.current) {
        await sleep(240);
        const co = await apiFetch('/api/towers/cashout', { method: 'POST' }).catch(() => null);
        if (co) {
          setGame(co.game);
          setBalanceLocal(co.balance);
          playSound('dp_cash', 0.75);
          setWinPopup({ mult: co.multiplier, payout: co.payout, kicker: 'AUTO CASHED OUT!' });
        }
      }
      await sleep(950);
    }
    setAutoRunning(false);
  }, [user, autoPath, autoBets, risk, apiFetch, setBalanceLocal, setAuthModalOpen, toast, betAmount]);

  useEffect(() => {
    return () => {
      autoStopRef.current = true;
    };
  }, []);

  const topMult = getTowersMult(activeRisk, 8);

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/towers.svg" width={24} height={24} alt="" />
          <h1>TOWERS</h1>
          <span className="xg-rtp-pill">90% RTP · UP TO {topMult.toLocaleString()}x</span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      <div className="xg-layout">
        {/* Left Controls Panel */}
        <div className="xg-controls">
          <div className="xg-tabs">
            <button
              type="button"
              className={`xg-tab ${modeTab === 'manual' ? 'active' : ''}`}
              disabled={isActive || autoRunning}
              onClick={() => setModeTab('manual')}
            >
              MANUAL
            </button>
            <button
              type="button"
              className={`xg-tab ${modeTab === 'auto' ? 'active' : ''}`}
              disabled={isActive || autoRunning}
              onClick={() => setModeTab('auto')}
            >
              AUTO PATH
            </button>
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>BET AMOUNT</span>
              <span className="gold">{user ? formatGems(user.balance) : '0'} GEMS</span>
            </div>
            <div className="xg-input-row">
              <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
              <input
                value={betStr}
                disabled={isActive || autoRunning}
                onChange={(e) => setBetStr(e.target.value)}
                onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 1000))}
              />
              <div className="xg-quick-btns">
                <button type="button" className="xg-qbtn" disabled={isActive || autoRunning} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, Math.floor(betAmount / 2))))}>1/2</button>
                <button type="button" className="xg-qbtn" disabled={isActive || autoRunning} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, betAmount * 2)))}>2x</button>
                <button type="button" className="xg-qbtn" disabled={isActive || autoRunning} onClick={() => user && setBetStr(formatGemsInputDisplay(user.balance))}>MAX</button>
              </div>
            </div>
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>DIFFICULTY</span>
              <span>{activeRisk === 'easy' ? '2/3 SAFE' : activeRisk === 'medium' ? '1/2 SAFE' : '1/3 SAFE'}</span>
            </div>
            <div className="xg-pill-grid cols-3">
              {(['easy', 'medium', 'hard'] as Risk[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`xg-pill ${activeRisk === r ? 'active' : ''}`}
                  disabled={isActive || autoRunning}
                  onClick={() => {
                    setRisk(r);
                    setGame(null);
                    setWinPopup(null);
                    setAutoPath((p) => p.map((t) => Math.min(t, TILES_PER_ROW[r] - 1)));
                    playSound('click', 0.35);
                  }}
                >
                  {r.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {modeTab === 'auto' && (
            <div className="xg-field">
              <div className="xg-label">
                <span>NUMBER OF BETS (0 = ∞)</span>
                <span className="green">{autoPath.length} FLOORS SET</span>
              </div>
              <div className="xg-input-row">
                <input
                  type="number"
                  min={0}
                  value={autoBets}
                  disabled={autoRunning}
                  onChange={(e) => setAutoBets(e.target.value)}
                />
                <button
                  type="button"
                  className="xg-qbtn"
                  disabled={autoRunning}
                  onClick={() => setAutoPath([])}
                >
                  CLEAR
                </button>
              </div>
            </div>
          )}

          <div className="xg-stat-box">
            <span>NEXT FLOOR</span>
            <strong className="gold">{getTowersMult(activeRisk, Math.min(8, clearedCount + 1)).toFixed(2)}x</strong>
          </div>

          <div className="xg-stat-box">
            <span>{isActive ? 'CURRENT PAYOUT' : 'TOP FLOOR PAYOUT'}</span>
            <strong>
              <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
              {formatGems(isActive ? game.payout : Math.floor(betAmount * topMult))}
            </strong>
          </div>

          {modeTab === 'auto' ? (
            <button
              type="button"
              className={autoRunning ? 'bevel xg-primary-btn' : 'bevel-gold xg-primary-btn'}
              onClick={() => {
                if (autoRunning) autoStopRef.current = true;
                else void runAutoLoop();
              }}
            >
              {autoRunning ? 'STOP AUTO PATH' : 'START AUTO PATH'}
            </button>
          ) : isActive ? (
            <>
              <button
                type="button"
                className="xg-cashout-btn"
                disabled={clearedCount < 1 || busy}
                onClick={() => void cashoutGame()}
              >
                CASH OUT {clearedCount > 0 ? `${formatGems(game.payout)} GEMS` : ''}
              </button>
              <button
                type="button"
                className="bevel-purple xg-primary-btn"
                style={{ height: 38, fontSize: 12 }}
                disabled={busy}
                onClick={pickRandomTile}
              >
                PICK RANDOM TILE
              </button>
            </>
          ) : (
            <button
              type="button"
              className="bevel-gold xg-primary-btn"
              disabled={busy}
              onClick={() => void startGame()}
            >
              PLACE BET
            </button>
          )}
        </div>

        {/* Right 8-Floor Tower Stage */}
        <div className={`xg-stage tw-stage ${game?.state === 'completed' && !game.won ? 'lost' : ''} ${boardShake ? 'shake' : ''}`}>
          <div className="xg-stage-header">
            <div className="xg-stage-pills">
              <span className="xg-chip">
                FLOOR <strong>{clearedCount} / 8</strong>
              </span>
              <span className="xg-chip">
                MULTIPLIER <strong className="gold">{(game?.currentMulti || 1).toFixed(2)}x</strong>
              </span>
            </div>
            {modeTab === 'auto' && !isActive && (
              <span className="xg-chip" style={{ borderColor: '#59E878', color: '#59E878' }}>
                Click tiles on Floors 1–8 to build Auto-Path
              </span>
            )}
          </div>

          <div className="tw-tower">
            {Array.from({ length: 8 }, (_, rowIdx) => {
              const rev = revealed[rowIdx];
              const isRowActive = isActive && rowIdx === activeFloor;
              const isRowPassed = Boolean(rev && rev.outcome === 'coin');
              const isRowLost = Boolean(rev && rev.outcome === 'lose');
              const mult = getTowersMult(activeRisk, rowIdx + 1);

              return (
                <div
                  key={rowIdx}
                  className={`tw-row ${isRowActive ? 'active' : isRowPassed ? 'passed' : isRowLost ? 'lost' : ''}`}
                >
                  <div className="tw-row-mult">{mult >= 100 ? `${Math.round(mult)}x` : `${mult.toFixed(2)}x`}</div>
                  <div className={`tw-tiles cols-${cols}`}>
                    {Array.from({ length: cols }, (_, tileIdx) => {
                      const isCompleted = game?.state === 'completed';
                      const fullRow = rev?.rowData || (isCompleted ? game?.deck?.[rowIdx] : null);
                      const flipped = Boolean(fullRow);
                      const tileType: 'coin' | 'lose' | null = fullRow ? fullRow[tileIdx] : null;
                      const wasClicked = Boolean(rev && rev.tile === tileIdx);
                      const isRest = flipped && !wasClicked;
                      const isMineHit = wasClicked && tileType === 'lose';
                      const canClickManual = isRowActive && modeTab === 'manual' && !busy;
                      const canClickAuto = modeTab === 'auto' && !isActive && !autoRunning;
                      const autoSelected = modeTab === 'auto' && !isActive && autoPath[rowIdx] === tileIdx;

                      // Exact HugoGambling/DonutPot staggered reveal delay
                      let delay = '0s';
                      if (flipped && !wasClicked) {
                        delay = rev
                          ? `${(0.28 + 0.06 * tileIdx).toFixed(2)}s`
                          : `${(0.32 + 0.06 * Math.max(0, rowIdx - clearedCount) + 0.03 * tileIdx).toFixed(2)}s`;
                      }

                      const showBurst = burstKey && burstKey.row === rowIdx && burstKey.tile === tileIdx;

                      return (
                        <div
                          key={tileIdx}
                          className={`tw-tile ${flipped ? 'flipped' : ''} ${isRest ? 'rest' : ''} ${
                            canClickManual || canClickAuto ? 'clickable' : ''
                          } ${autoSelected ? 'auto-picked' : ''} ${isMineHit ? 'mine-hit' : ''}`}
                          style={{ ['--tw-delay' as any]: delay }}
                        >
                          <button
                            type="button"
                            className="tw-tile-btn"
                            onClick={() => {
                              if (canClickManual) void revealTile(rowIdx, tileIdx);
                              else if (canClickAuto) toggleAutoPathTile(rowIdx, tileIdx);
                            }}
                          >
                            <div className="tw-face tw-front">
                              {autoSelected ? (
                                <span className="tw-auto-badge">{rowIdx + 1}</span>
                              ) : (
                                <span className="tw-emblem">H</span>
                              )}
                            </div>
                            <div className={`tw-face tw-back ${tileType === 'lose' ? 'mine' : 'gem'}`}>
                              {tileType && (
                                <img
                                  src={tileType === 'lose' ? '/assets/dp/towers/tnt.png' : '/assets/dp/towers/emerald.png'}
                                  alt={tileType === 'lose' ? 'TNT' : 'Emerald'}
                                  draggable={false}
                                />
                              )}
                            </div>
                          </button>

                          {showBurst && (
                            <div className={`tw-burst ${burstKey.type}`}>
                              {Array.from({ length: 12 }, (_, pIdx) => {
                                const s = pIdx + 1;
                                const seed = 3 * rowIdx + tileIdx;
                                const angle = (s / 12) * 360 + ((37 * seed + 53 * s) % 24) - 12;
                                const radius = 44 + ((13 * seed + 29 * s) % 26);
                                const size = 5 + ((7 * s + seed) % 4);
                                const dur = `${(0.5 + (s % 4) * 0.06).toFixed(2)}s`;
                                return (
                                  <i
                                    key={s}
                                    style={{
                                      ['--a' as any]: `${angle}deg`,
                                      ['--r' as any]: `${radius}px`,
                                      ['--s' as any]: `${size}px`,
                                      ['--t' as any]: dur,
                                    }}
                                  />
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {winPopup && (
            <div className="xg-win-popup">
              <div className="xg-win-kicker">{winPopup.kicker}</div>
              <div className="xg-win-mult">{winPopup.mult.toFixed(2)}x</div>
              <div className="xg-win-amt">
                <img src="/assets/icons/coin.png" width={16} height={16} alt="" />+{formatGems(winPopup.payout)}
              </div>
            </div>
          )}
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
