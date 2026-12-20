import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { playSound, playMinesTileSound, playMinesBombSound, playMinesCashoutSound } from '../utils/sound';
import './MinesPage.css';

const MINE_PRESETS = [1, 3, 5, 10, 20];

export const MinesPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();
  const [betAmount, setBetAmount] = useState('10000');
  const [minesCount, setMinesCount] = useState(3);
  const [game, setGame] = useState<any>(null);
  const [animatingTile, setAnimatingTile] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [boardShake, setBoardShake] = useState(false);

  useEffect(() => {
    if (!user) return;
    apiFetch('/api/mines/active')
      .then((d) => {
        if (d.game) {
          setGame(d.game);
          setBetAmount(String(d.game.amount || 10000));
          setMinesCount(d.game.mineCount || 3);
        }
      })
      .catch(() => {});
  }, [user, apiFetch]);

  async function startGame() {
    if (!user) return setAuthModalOpen(true);
    if (busy) return;
    setBusy(true);
    setBoardShake(false);
    try {
      const d = await apiFetch('/api/mines/start', {
        method: 'POST',
        body: JSON.stringify({ amount: Number(betAmount), mines: minesCount }),
      });
      setGame(d.game);
      setBalanceLocal(d.balance);
      playSound('click', 0.45);
      toast('Successfully started a mines round.', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function revealTile(idx: number) {
    if (!game || game.status !== 'active' || animatingTile !== null) return;
    if (game.revealed.includes(idx)) return;
    setAnimatingTile(idx);
    const minPulse = new Promise((res) => setTimeout(res, 170));
    try {
      const [d] = await Promise.all([
        apiFetch('/api/mines/reveal', {
          method: 'POST',
          body: JSON.stringify({ tile: idx }),
        }),
        minPulse,
      ]);
      setGame(d.game);
      setBalanceLocal(d.balance);
      if (d.hit === 'mine') {
        playMinesBombSound();
        setBoardShake(true);
        setTimeout(() => setBoardShake(false), 420);
      } else {
        playMinesTileSound(d.game.revealed.length);
        if (d.autoCashout) {
          playMinesCashoutSound();
          toast(`You won ${formatGems(d.payout)} from your mines round!`, 'success');
        }
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setAnimatingTile(null);
    }
  }

  async function cashout() {
    if (!game || game.status !== 'active' || busy || game.revealed.length === 0) return;
    setBusy(true);
    try {
      const d = await apiFetch('/api/mines/cashout', { method: 'POST' });
      setGame(d.game);
      setBalanceLocal(d.balance);
      playMinesCashoutSound();
      toast(`You won ${formatGems(d.payout)} from your mines round!`, 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function revealRandom() {
    if (!game || game.status !== 'active' || animatingTile !== null) return;
    const unrevealed = Array.from({ length: 25 }, (_, i) => i).filter((i) => !game.revealed.includes(i));
    if (!unrevealed.length) return;
    const pick = unrevealed[Math.floor(Math.random() * unrevealed.length)];
    revealTile(pick);
  }

  const isActive = game?.status === 'active';
  const isEnded = Boolean(game && game.status !== 'active');
  const didWin = game?.status === 'cashed';

  return (
    <div className="mn-container fadein">
      {/* Left Bet Interface (Exact 275px x 700px HugoGambling Panel) */}
      <div className="mn-betting-container">
        <div className="mn-betting-header">
          <p>BET INTERFACE</p>
        </div>

        <div className={`mn-inputs ${isActive ? 'playing' : ''}`}>
          <div className="mn-input-row">
            {/* BET AMOUNT */}
            <div className="mn-input-wrapper">
              <div className="mn-input-header">
                <p>BET AMOUNT</p>
              </div>
              <div className="mn-input-container">
                <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
                <input
                  type="number"
                  placeholder="0"
                  disabled={isActive}
                  value={betAmount}
                  onChange={(e) => setBetAmount(e.target.value)}
                />
                <button
                  type="button"
                  className="bevel-light mn-modifier"
                  disabled={isActive}
                  onClick={() => setBetAmount(String(Math.max(10, Math.floor(Number(betAmount) / 2))))}
                >
                  1/2
                </button>
                <button
                  type="button"
                  className="bevel-light mn-modifier"
                  disabled={isActive}
                  onClick={() => setBetAmount(String(Math.floor(Number(betAmount) * 2)))}
                >
                  2X
                </button>
                <button
                  type="button"
                  className="bevel-light mn-modifier"
                  disabled={isActive}
                  onClick={() => user && setBetAmount(String(Math.floor(user.balance)))}
                >
                  MAX
                </button>
              </div>
            </div>

            {/* AMOUNT OF MINES */}
            <div className="mn-input-wrapper">
              <div className="mn-input-header">
                <p>AMOUNT OF MINES</p>
                <span className="gold">{minesCount} / 24</span>
              </div>
              <div className="mn-input-container">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={24}
                  placeholder="3"
                  disabled={isActive}
                  value={minesCount}
                  onChange={(e) => setMinesCount(Math.max(1, Math.min(24, Number(e.target.value) || 1)))}
                />
              </div>
              {!isActive && (
                <div className="mn-presets">
                  {MINE_PRESETS.map((n) => (
                    <button
                      type="button"
                      key={n}
                      className={`bevel mn-preset-btn ${minesCount === n ? 'selected' : ''}`}
                      onClick={() => setMinesCount(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Live Payout + Multiplier Stats (Original gold-bg boxes) */}
          {isActive && (
            <div className="mn-current-stats">
              <div className="mn-current-cashout mn-gold-bg">
                <div className="mn-coin-prefix">
                  <img src="/assets/icons/coin.png" height={16} width={16} alt="" />
                </div>
                <p>{formatGems(game.currentPayout)}</p>
              </div>
              <div className="mn-current-multi mn-gold-bg">
                <p>x{Number(game.currentMulti || 1).toFixed(2)}</p>
              </div>
            </div>
          )}

          {/* Primary Action Button (PLACE BET -> CASHOUT active outline) */}
          <button
            type="button"
            className={`bevel-gold mn-bet-btn ${isActive ? 'active' : ''}`}
            disabled={busy || (isActive && game.revealed.length === 0)}
            onClick={() => (isActive ? cashout() : startGame())}
          >
            {isActive ? 'CASHOUT' : 'PLACE BET'}
          </button>

          {/* RANDOM TILE Button during active round */}
          {isActive && (
            <>
              <button
                type="button"
                className="bevel-light mn-random-btn"
                disabled={animatingTile !== null}
                onClick={revealRandom}
              >
                RANDOM TILE
              </button>
              <div className="mn-next-info">
                <span>NEXT GEM ({25 - game.mineCount - game.revealed.length} LEFT)</span>
                <span className="green">x{Number(game.nextMulti || 1).toFixed(2)}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Right 5x5 Mines Arena (Exact 860px x 700px HugoGambling Board) */}
      <div className="mn-content">
        <div className="mn-header">
          <img src="/assets/icons/mines.svg" height={14} width={14} alt="" />
          <p>MINES</p>
        </div>

        <div className={`mn-board ${boardShake ? 'shake' : ''}`}>
          {Array.from({ length: 25 }, (_, i) => {
            const isRevealed = Boolean(game?.revealed?.includes(i));
            const isMine = Boolean(isEnded && game?.mines?.includes(i));
            const isHitMine = Boolean(isEnded && game?.hitMine === i);
            const isGem = isRevealed && !isMine ? true : Boolean(isEnded && !isMine);
            const isTileActive = isRevealed || isHitMine;
            const isAnimating = animatingTile === i;

            const cls = [
              'mn-tile',
              isMine ? 'bomb' : isGem ? 'gem' : '',
              isTileActive ? 'active' : '',
              isAnimating ? 'animate' : '',
            ]
              .filter(Boolean)
              .join(' ');

            // Staggered wave delay for unrevealed tiles when round ends
            const waveDelay = isEnded && !isTileActive ? `${(i % 5 + Math.floor(i / 5)) * 22}ms` : '0ms';

            return (
              <button
                type="button"
                key={i}
                className={cls}
                style={{ transitionDelay: waveDelay }}
                onClick={() => revealTile(i)}
                aria-label={`Tile ${i + 1}`}
              >
                {/* Always mounted .popin layers (exact HugoGambling transition architecture) */}
                <img
                  src="/assets/icons/minesgem.png"
                  className="mn-popin mn-gem-img"
                  style={{ transitionDelay: waveDelay }}
                  alt=""
                  draggable={false}
                />
                <img
                  src="/assets/icons/greensparkles.png"
                  className="mn-popin mn-green-sparkles"
                  style={{ transitionDelay: waveDelay }}
                  alt=""
                  draggable={false}
                />
                <img
                  src="/assets/icons/bomb.png"
                  className="mn-popin mn-bomb-img"
                  style={{ transitionDelay: waveDelay }}
                  alt=""
                  draggable={false}
                />
                <img
                  src="/assets/icons/purplesparkles.png"
                  className="mn-popin mn-purple-sparkles"
                  style={{ transitionDelay: waveDelay }}
                  alt=""
                  draggable={false}
                />
              </button>
            );
          })}
        </div>

        {/* Exact Win / Loss Summary Card */}
        {isEnded && (
          <div className={`mn-summary ${didWin ? 'win' : 'loss'}`}>
            <p>{didWin ? 'YOU WON' : 'YOU LOST'}</p>
            <p className="mn-summary-multi">x{Number(didWin ? game.currentMulti || 0 : 0).toFixed(2)}</p>
            <p className="mn-amount-won">
              <img src="/assets/icons/coin.png" height={18} alt="" />
              <span>{didWin ? formatGems(game.currentPayout) : `-${formatGems(game.amount)}`}</span>
            </p>
            <div className="mn-summary-bar" />
            <button type="button" className="mn-try-btn" onClick={startGame}>
              {didWin ? 'PLAY AGAIN' : 'TRY AGAIN'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
