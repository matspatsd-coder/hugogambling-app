import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { playSound } from '../utils/sound';
import './BlackjackPage.css';

const SUIT_MAP: Record<string, string> = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function cardImgSrc(card: string): string {
  if (!card || card === 'HIDDEN') return '/assets/cards/back.png';
  const s = SUIT_MAP[card[0]];
  const r = card.slice(1);
  return s ? `/assets/cards/${s}${r}.png` : '/assets/cards/back.png';
}

function calcHandValue(cards: string[]): number {
  let total = 0;
  let aces = 0;
  for (const c of cards || []) {
    if (!c || c === 'HIDDEN') continue;
    const r = c.slice(1);
    if (r === 'A') {
      aces++;
      total += 11;
    } else if (r === 'J' || r === 'Q' || r === 'K') {
      total += 10;
    } else {
      total += parseInt(r, 10) || 0;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

const PERFECT_PAIRS_TABLE = [
  { name: 'Perfect pair', pays: 25, cards: ['♠8', '♠8'], desc: 'Same rank and same suit' },
  { name: 'Coloured pair', pays: 10, cards: ['♥Q', '♦Q'], desc: 'Same rank, same colour' },
  { name: 'Mixed pair', pays: 5, cards: ['♠4', '♥4'], desc: 'Same rank, different colour' },
];

const TWENTY_ONE_THREE_TABLE = [
  { name: 'Suited trips', pays: 100, cards: ['♦7', '♦7', '♦7'], desc: 'Three of the same card' },
  { name: 'Straight flush', pays: 40, cards: ['♣9', '♣10', '♣J'], desc: 'A run, all one suit' },
  { name: 'Three of a kind', pays: 30, cards: ['♠K', '♥K', '♦K'], desc: 'Same rank, mixed suits' },
  { name: 'Straight', pays: 10, cards: ['♥5', '♠6', '♦7'], desc: 'A run of three' },
  { name: 'Flush', pays: 4, cards: ['♦2', '♦9', '♦Q'], desc: 'Any three of one suit' },
];

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

export const BlackjackPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();
  const [betAmount, setBetAmount] = useState('10000');
  const [perfectPairs, setPerfectPairs] = useState('0');
  const [twentyOnePlus3, setTwentyOnePlus3] = useState('0');
  const [showSideHelp, setShowSideHelp] = useState(false);
  const [game, setGame] = useState<any>(null);
  const [dealerVisibleCount, setDealerVisibleCount] = useState<number>(2);
  const [holeFlipped, setHoleFlipped] = useState<boolean>(false);
  const [showResult, setShowResult] = useState<boolean>(false);
  const [showSideChips, setShowSideChips] = useState<boolean>(false);
  const [busy, setBusy] = useState(false);
  const seqRef = useRef(0);

  // Preload all 53 card PNGs
  useEffect(() => {
    for (const s of Object.values(SUIT_MAP)) {
      for (const r of RANKS) {
        new Image().src = `/assets/cards/${s}${r}.png`;
      }
    }
    new Image().src = '/assets/cards/back.png';
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch('/api/blackjack/active')
      .then((d) => {
        if (d.game) {
          setGame(d.game);
          setDealerVisibleCount(d.game.dealerCards?.length || 2);
          setShowResult(d.game.status === 'settled');
          setShowSideChips(true);
        }
      })
      .catch(() => {});
  }, [user, apiFetch]);

  // Choreographed HugoGambling Dealer Reveal Sequence (hole card flip -> draw cards -> show result!)
  async function animateSettlement(finalGame: any, finalBalance: number, isInitialDeal: boolean) {
    const seq = ++seqRef.current;
    const fullDealer: string[] = finalGame.dealerCards || [];

    if (finalGame.status !== 'settled') {
      setGame(finalGame);
      setDealerVisibleCount(fullDealer.length);
      setHoleFlipped(false);
      setShowResult(false);
      setBalanceLocal(finalBalance);
      playSound('card', 0.72);
      if (isInitialDeal) {
        setTimeout(() => playSound('card', 0.72), 300);
        await sleep(520);
        if (seq === seqRef.current) setShowSideChips(true);
      }
      return;
    }

    // Settled: start with dealer showing 1 card + face-down hole card
    setGame(finalGame);
    setShowResult(false);
    setHoleFlipped(false);
    setDealerVisibleCount(1);
    playSound('card', 0.72);
    if (isInitialDeal) {
      setTimeout(() => playSound('card', 0.72), 280);
      await sleep(520);
      if (seq !== seqRef.current) return;
      setShowSideChips(true);
    }

    await sleep(420);
    if (seq !== seqRef.current) return;

    // Flip dealer's 2nd (hole) card
    if (fullDealer.length >= 2) {
      setDealerVisibleCount(2);
      setHoleFlipped(true);
      playSound('card', 0.75);
      await sleep(520);
    }

    // Draw remaining dealer cards one by one
    for (let k = 3; k <= fullDealer.length; k++) {
      if (seq !== seqRef.current) return;
      setDealerVisibleCount(k);
      playSound('card', 0.75);
      await sleep(520);
    }

    if (seq !== seqRef.current) return;
    setShowResult(true);
    setBalanceLocal(finalBalance);

    const handStake =
      (finalGame.hands || []).reduce((s: number, h: any) => s + (h.bet || 0), 0) + (finalGame.insuranceCost || 0);
    const sideStake =
      (finalGame.sideBetDetails?.perfectPairs?.stake || 0) +
      (finalGame.sideBetDetails?.twentyOneThree?.stake || 0);
    const sideWon =
      (finalGame.sideBetResults?.perfectPairs || 0) + (finalGame.sideBetResults?.twentyOnePlus3 || 0);
    const net = (finalGame.totalPayout || 0) + sideWon - (handStake + sideStake);

    if (net > 0) {
      playSound('win', 0.68);
      toast(`You won ${formatGems(net)} Gems.`, 'success');
    } else if (net === 0) {
      toast('Push — your bet is returned.', 'info');
    } else {
      playSound('lose', 0.65);
    }
  }

  async function deal() {
    if (!user) return setAuthModalOpen(true);
    if (busy) return;
    setBusy(true);
    setShowResult(false);
    setShowSideChips(false);
    try {
      const d = await apiFetch('/api/blackjack', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(betAmount),
          sideBets: {
            perfectPairs: Number(perfectPairs || 0),
            twentyOneThree: Number(twentyOnePlus3 || 0),
          },
        }),
      });
      await animateSettlement(d.game, d.balance, true);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function act(action: 'hit' | 'stand' | 'double' | 'split' | 'insurance') {
    if (!game || game.status !== 'playing' || busy) return;
    setBusy(true);
    try {
      const d = await apiFetch(`/api/blackjack/${action}`, { method: 'POST' });
      if (action === 'insurance') {
        setGame(d.game);
        setBalanceLocal(d.balance);
        playSound('click', 0.6);
        toast(
          d.game.insurancePayout > 0
            ? `Insurance paid 2:1 (+${formatGems(d.game.insurancePayout)} Gems)!`
            : 'Insurance placed (0.5x stake).',
          'info'
        );
      } else {
        await animateSettlement(d.game, d.balance, action === 'split');
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const isPlaying = game?.status === 'playing';
  const actions: string[] = game?.actions || [];
  const handStake = game
    ? (game.hands || []).reduce((s: number, h: any) => s + (h.bet || 0), 0) + (game.insuranceCost || 0)
    : 0;
  const totalSideStake =
    (game?.sideBetDetails?.perfectPairs?.stake || 0) + (game?.sideBetDetails?.twentyOneThree?.stake || 0);
  const totalSideWon =
    (game?.sideBetResults?.perfectPairs || 0) + (game?.sideBetResults?.twentyOnePlus3 || 0);
  const netResult =
    game?.status === 'settled' ? (game.totalPayout || 0) + totalSideWon - (handStake + totalSideStake) : 0;

  // Build visible dealer cards based on reveal step
  const rawDealer: string[] = game?.dealerCards || [];
  const displayedDealerCards = game
    ? game.status === 'playing'
      ? rawDealer
      : dealerVisibleCount === 1
      ? [rawDealer[0], 'HIDDEN']
      : rawDealer.slice(0, dealerVisibleCount)
    : [];
  const displayedDealerVal =
    game && (game.status === 'settled' && dealerVisibleCount >= 2)
      ? calcHandValue(displayedDealerCards)
      : undefined;

  return (
    <div className="bj-container fadein">
      {/* Left Bet Interface (Exact 1:1 275px x 700px HugoGambling Column) */}
      <div className="bj-betting-container">
        <div className="bj-betting-header">
          <p>BET INTERFACE</p>
        </div>

        <div className={`bj-inputs ${isPlaying ? 'in-round' : ''}`}>
          {/* BET AMOUNT */}
          <div className="bj-input-wrapper">
            <div className="bj-input-header">
              <p>BET AMOUNT</p>
            </div>
            <div className="bj-input-container">
              <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
              <input
                type="number"
                placeholder="0"
                disabled={isPlaying}
                value={betAmount}
                onChange={(e) => setBetAmount(e.target.value)}
              />
              <button
                type="button"
                className="bevel-light bj-modifier"
                disabled={isPlaying}
                onClick={() => setBetAmount(String(Math.max(10, Math.floor(Number(betAmount) / 2))))}
              >
                1/2
              </button>
              <button
                type="button"
                className="bevel-light bj-modifier"
                disabled={isPlaying}
                onClick={() => setBetAmount(String(Math.floor(Number(betAmount) * 2)))}
              >
                2X
              </button>
              <button
                type="button"
                className="bevel-light bj-modifier"
                disabled={isPlaying}
                onClick={() => user && setBetAmount(String(Math.floor(user.balance)))}
              >
                MAX
              </button>
            </div>
          </div>

          {/* SIDE BETS HEADER LINK */}
          <div className="bj-side-header">
            <button type="button" className="bj-side-link" onClick={() => setShowSideHelp(true)}>
              <span>SIDE BETS</span>
              <span className="bj-what">?</span>
            </button>
          </div>

          {/* 2-Col Side Bets Inputs */}
          <div className="bj-side-inputs">
            <div className="bj-input-wrapper">
              <div className="bj-input-header">
                <p>PERFECT PAIRS</p>
              </div>
              <div className="bj-input-container">
                <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
                <input
                  type="number"
                  min={0}
                  placeholder="0"
                  disabled={isPlaying}
                  value={perfectPairs}
                  onChange={(e) => setPerfectPairs(e.target.value)}
                />
              </div>
            </div>

            <div className="bj-input-wrapper">
              <div className="bj-input-header">
                <p>21+3</p>
              </div>
              <div className="bj-input-container">
                <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
                <input
                  type="number"
                  min={0}
                  placeholder="0"
                  disabled={isPlaying}
                  value={twentyOnePlus3}
                  onChange={(e) => setTwentyOnePlus3(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* In-Round Hand Stake + 2x2 Action Grid (Exact HugoGambling Left Controls) */}
          {isPlaying ? (
            <>
              <div className="bj-staked">
                <p>HAND STAKE</p>
                <span>
                  <img src="/assets/icons/coin.png" height={14} width={14} alt="" />
                  {formatGems(handStake)}
                </span>
              </div>

              <div className="bj-actions">
                <button
                  type="button"
                  className="bj-action hit"
                  disabled={busy || !actions.includes('hit')}
                  onClick={() => act('hit')}
                >
                  HIT
                </button>
                <button
                  type="button"
                  className="bj-action stand"
                  disabled={busy || !actions.includes('stand')}
                  onClick={() => act('stand')}
                >
                  STAND
                </button>
                <button
                  type="button"
                  className="bj-action"
                  disabled={busy || !actions.includes('double')}
                  onClick={() => act('double')}
                >
                  DOUBLE
                </button>
                <button
                  type="button"
                  className="bj-action"
                  disabled={busy || !actions.includes('split')}
                  onClick={() => act('split')}
                >
                  SPLIT
                </button>
                {actions.includes('insurance') && (
                  <button
                    type="button"
                    className="bj-action insurance"
                    disabled={busy}
                    onClick={() => act('insurance')}
                  >
                    INSURANCE
                  </button>
                )}
              </div>
            </>
          ) : (
            <button type="button" className="bevel-gold bj-bet-btn" disabled={busy} onClick={deal}>
              {busy ? (game?.status === 'settled' ? 'REVEALING…' : 'DEALING…') : 'PLACE BET'}
            </button>
          )}
        </div>
      </div>

      {/* Right Table Arena (Exact 860px x 700px HugoGambling Table) */}
      <div className="bj-content">
        <div className="bj-header">
          <img src="/assets/icons/blackjack.svg" height={14} width={14} alt="" />
          <p>BLACKJACK</p>
        </div>

        <div className="bj-table">
          {!game ? (
            <div className="bj-empty">
              <p className="bj-felt-title">WINS PAY 1.9X · BLACKJACK PAYS 2.375X</p>
              <div className="bj-felt-rule" />
              <p className="bj-felt-sub">Dealer must stand on 17 and draw to 16</p>
            </div>
          ) : (
            <>
              {/* Dealer Hand */}
              <div className="bj-hand">
                <div className="bj-cards">
                  {displayedDealerCards.map((c, idx) => (
                    <div
                      key={`${game.id}-d-${idx}`}
                      className="bj-slot"
                      style={{ zIndex: idx, animationDelay: idx < 2 ? `${idx * 240}ms` : '0ms' }}
                    >
                      <div className={`bj-card ${holeFlipped && idx === 1 ? 'flip-in' : ''}`}>
                        <img src={cardImgSrc(c)} alt={c === 'HIDDEN' ? 'Face-down card' : c} draggable={false} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className={`bj-value ${displayedDealerVal === undefined ? 'placeholder' : displayedDealerVal > 21 ? 'bust' : ''}`}>
                  {displayedDealerVal ?? 0}
                </div>
                <p className="bj-label">DEALER</p>
              </div>

              {/* Floating Settled Result Plaque */}
              {game.status === 'settled' && showResult && (
                <div className={`bj-result ${netResult > 0 ? 'win' : netResult === 0 ? 'push' : 'loss'}`}>
                  <p>{netResult > 0 ? 'YOU WON' : netResult === 0 ? 'PUSH' : 'YOU LOST'}</p>
                  <span>
                    <img src="/assets/icons/coin.png" height={16} alt="" />
                    {netResult > 0 ? '+' : ''}
                    {formatGems(netResult)}
                  </span>
                </div>
              )}

              {/* Player Hands (up to 4 split hands) */}
              <div className="bj-player-hands">
                {(game.hands || []).map((h: any, hIdx: number) => {
                  const isActiveHand = isPlaying && game.hands.length > 1 && game.activeHand === hIdx;
                  const isDimmed = isPlaying && game.hands.length > 1 && game.activeHand !== hIdx;
                  const outcomeCls =
                    game.status === 'settled' && showResult
                      ? h.result === 'win' || h.result === 'blackjack'
                        ? 'win'
                        : h.result === 'push'
                        ? 'push'
                        : 'lose'
                      : '';
                  return (
                    <div
                      key={hIdx}
                      className={`bj-hand ${isActiveHand ? 'active' : ''} ${isDimmed ? 'dimmed' : ''}`}
                    >
                      <div className="bj-cards">
                        {(h.cards || []).map((c: string, cIdx: number) => (
                          <div
                            key={`${game.id}-p-${hIdx}-${cIdx}-${c}`}
                            className="bj-slot"
                            style={{ zIndex: cIdx, animationDelay: cIdx < 2 ? `${cIdx * 240}ms` : '0ms' }}
                          >
                            <div className="bj-card">
                              <img src={cardImgSrc(c)} alt={c} draggable={false} />
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className={`bj-value ${h.value > 21 ? 'bust' : ''} ${outcomeCls}`}>
                        {h.value}
                        {h.doubled && <span className="bj-tag">2X</span>}
                      </div>
                      <p className="bj-label">{game.hands.length > 1 ? `HAND ${hIdx + 1}` : 'YOU'}</p>
                    </div>
                  );
                })}
              </div>

              {/* Animated Side Bet Chips */}
              {(game.sideBetResults?.perfectPairs > 0 || game.sideBetResults?.twentyOnePlus3 > 0) && (
                <div className={`bj-side-chips ${showSideChips ? 'shown' : ''}`}>
                  {game.sideBetResults.perfectPairs > 0 && (
                    <div className="bj-chip">
                      <span className="white">PERFECT PAIRS</span>
                      <span style={{ color: '#8079B8', fontWeight: 400 }}>
                        {game.sideBetDetails?.perfectPairs?.label || 'Win'}
                      </span>
                      <span className="green">+{formatGems(game.sideBetResults.perfectPairs)}</span>
                    </div>
                  )}
                  {game.sideBetResults.twentyOnePlus3 > 0 && (
                    <div className="bj-chip">
                      <span className="white">21+3</span>
                      <span style={{ color: '#8079B8', fontWeight: 400 }}>
                        {game.sideBetDetails?.twentyOneThree?.label || 'Win'}
                      </span>
                      <span className="green">+{formatGems(game.sideBetResults.twentyOnePlus3)}</span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Exact HugoGambling Side Bets Info Modal */}
      {showSideHelp && (
        <div className="bj-modal-overlay" onClick={() => setShowSideHelp(false)}>
          <div className="bj-modal" onClick={(e) => e.stopPropagation()}>
            <div className="bj-modal-header">
              <p>SIDE BETS</p>
              <button
                type="button"
                onClick={() => setShowSideHelp(false)}
                style={{ background: 'none', border: 'none', color: '#9F9AC8', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div className="bj-modal-body">
              <p style={{ marginBottom: 16, lineHeight: 1.55 }}>
                Side bets are settled from the opening deal alone — your first two cards and the dealer&apos;s up card.
                They win or lose before you act, and how the hand plays out afterwards doesn&apos;t change them.
              </p>

              <div className="bj-bet-block">
                <div className="bj-bet-title">
                  <span className="white bold" style={{ fontSize: 14 }}>PERFECT PAIRS</span>
                  <span style={{ color: '#BBB2F0', fontSize: 11 }}>Your two cards</span>
                </div>
                {PERFECT_PAIRS_TABLE.map((row) => (
                  <div className="bj-bet-row" key={row.name}>
                    <div style={{ display: 'flex' }}>
                      {row.cards.map((c, idx) => (
                        <img
                          key={idx}
                          src={cardImgSrc(c)}
                          height={56}
                          alt={c}
                          style={{ marginLeft: idx ? -12 : 0, borderRadius: 4, boxShadow: '0 2px 6px rgba(0,0,0,0.4)' }}
                        />
                      ))}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p className="white bold">{row.name}</p>
                      <p style={{ color: '#8079B8', fontSize: 11.5, marginTop: 2 }}>{row.desc}</p>
                    </div>
                    <span style={{ color: '#F4C550', fontSize: 15, fontWeight: 700 }}>{row.pays}:1</span>
                  </div>
                ))}
              </div>

              <div className="bj-bet-block">
                <div className="bj-bet-title">
                  <span className="white bold" style={{ fontSize: 14 }}>21+3</span>
                  <span style={{ color: '#BBB2F0', fontSize: 11 }}>Your two cards + dealer&apos;s up card</span>
                </div>
                {TWENTY_ONE_THREE_TABLE.map((row) => (
                  <div className="bj-bet-row" key={row.name}>
                    <div style={{ display: 'flex' }}>
                      {row.cards.map((c, idx) => (
                        <img
                          key={idx}
                          src={cardImgSrc(c)}
                          height={56}
                          alt={c}
                          style={{ marginLeft: idx ? -14 : 0, borderRadius: 4, boxShadow: '0 2px 6px rgba(0,0,0,0.4)' }}
                        />
                      ))}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p className="white bold">{row.name}</p>
                      <p style={{ color: '#8079B8', fontSize: 11.5, marginTop: 2 }}>{row.desc}</p>
                    </div>
                    <span style={{ color: '#F4C550', fontSize: 15, fontWeight: 700 }}>{row.pays}:1</span>
                  </div>
                ))}
              </div>

              <p style={{ color: '#6E67A5', fontSize: 12, lineHeight: 1.5 }}>
                Payouts are shown as profit to stake — a 10:1 win on 100 returns 1,100. Aces count high or low for
                straights. Cards are drawn independently, so the same card can appear more than once.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
