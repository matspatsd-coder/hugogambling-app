import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { playSound, synthSoftLose } from '../utils/sound';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './ExtraGames.css';

// Complete 50-Item Minecraft 1.21 Catalog served 100% locally from /assets/dp/upgrader/
const BASE = '/assets/dp/upgrader/';
const UPGRADER_BANDS: Record<number, Array<[string, string]>> = {
  1: [
    ['Wood Sword', BASE + 'wooden_sword.png'],
    ['Stone Axe', BASE + 'stone_axe.png'],
    ['Iron Pickaxe', BASE + 'iron_pickaxe.png'],
    ['Bread', BASE + 'bread.png'],
    ['Fishing Rod', BASE + 'fishing_rod.png'],
    ['Coal Block', BASE + 'coal_block.png'],
    ['Arrow', BASE + 'arrow.png'],
    ['Bone', BASE + 'bone.png'],
    ['Leather Helmet', BASE + 'leather_helmet.png'],
    ['Pumpkin', BASE + 'carved_pumpkin.png'],
  ],
  2: [
    ['Gold Sword', BASE + 'golden_sword.png'],
    ['Bow', BASE + 'bow.png'],
    ['Iron Helmet', BASE + 'iron_helmet.png'],
    ['Gold Block', BASE + 'gold_block.png'],
    ['Emerald', BASE + 'emerald.png'],
    ['Blaze Rod', BASE + 'blaze_rod.png'],
    ['Ender Pearl', BASE + 'ender_pearl.png'],
    ['Lapis Block', BASE + 'lapis_block.png'],
    ['Amethyst Shard', BASE + 'amethyst_shard.png'],
    ['Trident', BASE + 'trident.png'],
  ],
  3: [
    ['Diamond Sword', BASE + 'diamond_sword.png'],
    ['Diamond Block', BASE + 'diamond_block.png'],
    ['Enchanted Bow', BASE + 'bow.png'],
    ['Beacon', BASE + 'beacon.png'],
    ['Elytra', BASE + 'elytra.png'],
    ['Totem', BASE + 'totem_of_undying.png'],
    ['End Crystal', BASE + 'end_crystal.png'],
    ['Conduit', BASE + 'conduit.png'],
    ['Netherite Ingot', BASE + 'netherite_ingot.png'],
    ['Golden Apple', BASE + 'golden_apple.png'],
  ],
  4: [
    ['Netherite Sword', BASE + 'netherite_sword.png'],
    ['Netherite Helmet', BASE + 'netherite_helmet.png'],
    ['Netherite Pickaxe', BASE + 'netherite_pickaxe.png'],
    ['Emerald Block', BASE + 'emerald_block.png'],
    ['Netherite Block', BASE + 'netherite_block.png'],
    ['Notch Apple', BASE + 'golden_apple.png'],
    ['Wither Skull', BASE + 'nether_star.png'],
    ['Nether Star', BASE + 'nether_star.png'],
    ['Heart of the Sea', BASE + 'heart_of_the_sea.png'],
    ['Dragon Head', BASE + 'dragon_breath.png'],
  ],
  5: [
    ['Dragon Egg', BASE + 'dragon_egg.png'],
    ['Enchanted Elytra', BASE + 'elytra.png'],
    ['Netherite Blade', BASE + 'netherite_sword.png'],
    ['Beacon Array', BASE + 'beacon.png'],
    ['Nether Star Stack', BASE + 'nether_star.png'],
    ['Netherite Armor', BASE + 'netherite_chestplate.png'],
    ['Enchanted Trident', BASE + 'trident.png'],
    ['Emerald Beacon', BASE + 'beacon.png'],
    ['Dragon Armor', BASE + 'netherite_chestplate.png'],
    ['Cosmic Beacon', BASE + 'beacon.png'],
  ],
};

function getUpgraderItem(multDec: number) {
  let pair: [string, string] | undefined;
  const clampIdx = (v: number) => Math.max(0, Math.min(9, Math.round(v)));
  if (multDec <= 2.5) pair = UPGRADER_BANDS[1][clampIdx((multDec - 1) / (1.5 / 9))];
  else if (multDec <= 5) pair = UPGRADER_BANDS[2][clampIdx((multDec - 2.5) / (2.5 / 9))];
  else if (multDec <= 50) pair = UPGRADER_BANDS[3][clampIdx((multDec - 5) / 5)];
  else if (multDec <= 100) pair = UPGRADER_BANDS[4][clampIdx((multDec - 50) / (50 / 9))];
  else pair = UPGRADER_BANDS[5][clampIdx((multDec - 100) / 100)];
  const p = pair || UPGRADER_BANDS[5][9];
  return { name: p[0], image: p[1] };
}

function getUpgraderTier(multDec: number): number {
  return multDec >= 20 ? 3 : multDec >= 5 ? 2 : multDec >= 2 ? 1 : 0;
}

const PRESETS = [150, 200, 300, 500, 1000, 2500, 5000, 10000, 25000, 100000];
const K_MIN = Math.log(110);
const K_MAX = Math.log(100000);
const CIRCUMFERENCE = 2 * Math.PI * 84; // 527.7876

const sliderToMult = (s: number) => Math.max(110, Math.min(100000, Math.round(Math.exp(K_MIN + (s / 1000) * (K_MAX - K_MIN)))));
const multToSlider = (m: number) => Math.round(((Math.log(Math.max(110, Math.min(100000, m))) - K_MIN) / (K_MAX - K_MIN)) * 1000);

export const UpgraderPage: React.FC = () => {
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [betStr, setBetStr] = useState('1,000');
  const [multX100, setMultX100] = useState<number>(200); // 2.00x
  const [mode, setMode] = useState<'under' | 'over'>('under');
  const [fastMode, setFastMode] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [spinMs, setSpinMs] = useState(4000);
  const [lastResult, setLastResult] = useState<{ won: boolean; payout: number; outcome: number; mult: number } | null>(null);
  const [history, setHistory] = useState<Array<{ id: string; won: boolean; mult: number }>>([]);
  const rotRef = useRef(0);

  const betAmount = Math.max(0, Math.floor(parseGemsInput(betStr)));
  const multDec = multX100 / 100;
  const winChanceScaled = Math.floor((100 * 0.9 * 1_000_000) / multX100);
  const winChancePct = winChanceScaled / 10000;
  const zoneFraction = winChanceScaled / 1_000_000;
  const targetPayout = Math.floor((betAmount * multX100) / 100);
  const targetItem = useMemo(() => getUpgraderItem(multDec), [multDec]);
  const tier = getUpgraderTier(multDec);

  const zoneStartDeg = mode === 'under' ? -90 : 360 * (1 - zoneFraction) - 90;
  const zoneDash = `${(CIRCUMFERENCE * zoneFraction).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`;

  async function spinUpgrader() {
    if (!user) return setAuthModalOpen(true);
    if (spinning) return;
    if (betAmount < 1) return toast('Enter a valid bet amount.', 'error');
    setSpinning(true);
    setLastResult(null);
    playSound('click', 0.4);

    try {
      const d = await apiFetch('/api/upgrader/bet', {
        method: 'POST',
        body: JSON.stringify({ amount: betAmount, multiplier: multX100, mode }),
      });
      setBalanceLocal(d.balanceAfterBet);

      const angleDeg = (d.game.outcome / 1_000_000) * 360;
      const baseFull = rotRef.current - (rotRef.current % 360);
      const turns = fastMode ? 2 : 5;
      const dur = fastMode ? 1200 : 4000;
      const nextRot = baseFull + 360 * turns + angleDeg;
      rotRef.current = nextRot;
      setSpinMs(dur);
      requestAnimationFrame(() => setRotation(nextRot));

      window.setTimeout(() => {
        setSpinning(false);
        setBalanceLocal(d.balance);
        setLastResult({
          won: d.game.won,
          payout: d.game.payout,
          outcome: d.game.outcome,
          mult: d.game.multiplier / 100,
        });
        setHistory((prev) => [{ id: d.game.id, won: d.game.won, mult: d.game.multiplier / 100 }, ...prev.slice(0, 11)]);
        if (d.game.won) playSound('dp_cash', 0.8);
        else synthSoftLose(0.8);
      }, dur + 60);
    } catch (err: any) {
      setSpinning(false);
      toast(err.message, 'error');
    }
  }

  useEffect(() => {
    setLastResult(null);
  }, [multX100, mode]);

  return (
    <div className="xg-page">
      <div className="xg-topbar">
        <div className="xg-title-row">
          <img src="/assets/icons/upgrader.svg" width={24} height={24} alt="" />
          <h1>UPGRADER</h1>
          <span className="xg-rtp-pill">90% RTP · 1.10x – 1,000x · 50 MINECRAFT ITEMS</span>
        </div>
        <Link to="/docs/provably" className="provably" style={{ width: 'auto', padding: '0 14px', borderRadius: 4 }}>
          PROVABLY FAIR
        </Link>
      </div>

      <div className="xg-layout">
        {/* Left Controls */}
        <div className="xg-controls">
          <div className="xg-field">
            <div className="xg-label">
              <span>BET AMOUNT</span>
              <span className="gold">{user ? formatGems(user.balance) : '0'} GEMS</span>
            </div>
            <div className="xg-input-row">
              <img src="/assets/icons/coin.png" width={16} height={16} alt="" />
              <input
                value={betStr}
                disabled={spinning}
                onChange={(e) => setBetStr(e.target.value)}
                onBlur={() => setBetStr(formatGemsInputDisplay(betAmount || 1000))}
              />
              <div className="xg-quick-btns">
                <button type="button" className="xg-qbtn" disabled={spinning} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, Math.floor(betAmount / 2))))}>1/2</button>
                <button type="button" className="xg-qbtn" disabled={spinning} onClick={() => setBetStr(formatGemsInputDisplay(Math.max(1, betAmount * 2)))}>2x</button>
                <button type="button" className="xg-qbtn" disabled={spinning} onClick={() => user && setBetStr(formatGemsInputDisplay(user.balance))}>MAX</button>
              </div>
            </div>
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>TARGET MULTIPLIER</span>
              <span className="green">{winChancePct.toFixed(2)}% CHANCE</span>
            </div>
            <div className="xg-pill-grid cols-2">
              <div className="xg-input-row" style={{ height: 38 }}>
                <input
                  type="number"
                  step="0.1"
                  min="1.1"
                  max="1000"
                  disabled={spinning}
                  value={Number(multDec.toFixed(2))}
                  onChange={(e) => {
                    const v = Math.round(Number(e.target.value) * 100);
                    if (Number.isFinite(v)) setMultX100(Math.max(110, Math.min(100000, v)));
                  }}
                />
                <span className="gold bold" style={{ fontSize: 12 }}>x</span>
              </div>
              <div className="xg-input-row" style={{ height: 38 }}>
                <input
                  type="number"
                  step="0.1"
                  min="0.09"
                  max="81.81"
                  disabled={spinning}
                  value={Number(winChancePct.toFixed(2))}
                  onChange={(e) => {
                    const c = Number(e.target.value);
                    if (c > 0.05 && c <= 82) {
                      setMultX100(Math.max(110, Math.min(100000, Math.round((90 / c) * 100))));
                    }
                  }}
                />
                <span className="green bold" style={{ fontSize: 12 }}>%</span>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={1000}
              value={multToSlider(multX100)}
              disabled={spinning}
              onChange={(e) => setMultX100(sliderToMult(Number(e.target.value)))}
              style={{ width: '100%', accentColor: '#FCA31E', marginTop: 4 }}
            />
          </div>

          <div className="xg-field">
            <div className="xg-label">
              <span>WIN ZONE</span>
              <span>{fastMode ? 'FAST 1.2s' : 'NORMAL 4.0s'}</span>
            </div>
            <div className="xg-pill-grid cols-3">
              <button type="button" className={`xg-pill ${mode === 'under' ? 'active' : ''}`} disabled={spinning} onClick={() => setMode('under')}>
                START
              </button>
              <button type="button" className={`xg-pill ${mode === 'over' ? 'active' : ''}`} disabled={spinning} onClick={() => setMode('over')}>
                END
              </button>
              <button type="button" className={`xg-pill ${fastMode ? 'active' : ''}`} disabled={spinning} onClick={() => setFastMode((v) => !v)}>
                {fastMode ? '⚡ FAST' : 'NORMAL'}
              </button>
            </div>
          </div>

          <div className="xg-stat-box">
            <span>TARGET PAYOUT</span>
            <strong className="gold">
              <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
              {formatGems(targetPayout)}
            </strong>
          </div>

          <button
            type="button"
            className="bevel-gold xg-primary-btn"
            disabled={spinning}
            onClick={() => void spinUpgrader()}
          >
            {spinning ? 'SPINNING...' : `UPGRADE FOR ${multDec >= 100 ? Math.round(multDec) : multDec.toFixed(2)}x`}
          </button>
        </div>

        {/* Right SVG Wheel Stage + 10 Minecraft Target Presets */}
        <div className="xg-stage up-stage">
          {history.length > 0 && (
            <div className="up-history">
              {history.map((h) => (
                <span key={h.id} className={`up-hist-pill ${h.won ? 'win' : 'lose'}`}>
                  {h.mult >= 100 ? `${Math.round(h.mult)}x` : `${h.mult.toFixed(2)}x`}
                </span>
              ))}
            </div>
          )}

          <div className="up-arena">
            {/* Left Card: Your Bet */}
            <div className="up-card">
              <span className="up-card-kicker">YOUR BET</span>
              <div className="up-card-art">
                <img src="/assets/icons/coin.png" alt="Gems" />
              </div>
              <strong className="up-card-name">HugoSMP Gems</strong>
              <span className="up-card-val">{formatGems(betAmount)}</span>
            </div>

            {/* Center SVG Target Wheel */}
            <div className={`up-wheel-wrap ${lastResult ? (lastResult.won ? 'won' : 'lost') : ''}`}>
              <svg className="up-wheel-svg" viewBox="0 0 200 200">
                <circle className="up-wheel-track" cx="100" cy="100" r="84" />
                <circle
                  className="up-wheel-zone"
                  cx="100"
                  cy="100"
                  r="84"
                  style={{
                    strokeDasharray: zoneDash,
                    transform: `rotate(${zoneStartDeg}deg)`,
                    transformOrigin: '100px 100px',
                  }}
                />
                <circle className="up-wheel-inner" cx="100" cy="100" r="70" />
              </svg>

              {/* Rotating Golden Needle Pointer */}
              <div
                className="up-pointer"
                style={{
                  transform: `rotate(${rotation}deg)`,
                  transition: `transform ${spinMs}ms cubic-bezier(0.12, 0.75, 0.15, 1)`,
                }}
              >
                <div className="up-pointer-tip" />
              </div>

              <div className="up-wheel-center">
                {lastResult ? (
                  lastResult.won ? (
                    <>
                      <span className="up-res-tag win">YOU WON!</span>
                      <span className="up-res-val gold">+{formatGems(lastResult.payout)}</span>
                    </>
                  ) : (
                    <>
                      <span className="up-res-tag lose">NOT THIS TIME</span>
                      <span className="up-res-roll">Roll {(lastResult.outcome / 10000).toFixed(2)}</span>
                    </>
                  )
                ) : (
                  <>
                    <span className="up-center-pct">{winChancePct.toFixed(2)}%</span>
                    <span className="up-center-mult">{multDec >= 100 ? `${Math.round(multDec)}x` : `${multDec.toFixed(2)}x`}</span>
                  </>
                )}
              </div>
            </div>

            {/* Right Card: Target Minecraft 1.21 Item */}
            <div className={`up-card target tier-${tier}`}>
              <span className="up-card-kicker">TARGET ITEM</span>
              <div className={`up-card-art tier-${tier}`}>
                <img src={targetItem.image} alt={targetItem.name} draggable={false} />
              </div>
              <strong className="up-card-name">{targetItem.name}</strong>
              <span className="up-card-val gold">{formatGems(targetPayout)}</span>
            </div>
          </div>

          {/* 10 Minecraft Target Presets */}
          <div className="up-presets">
            {PRESETS.map((m) => {
              const dec = m / 100;
              const it = getUpgraderItem(dec);
              const t = getUpgraderTier(dec);
              return (
                <button
                  key={m}
                  type="button"
                  disabled={spinning}
                  className={`up-preset tier-${t} ${multX100 === m ? 'active' : ''}`}
                  onClick={() => {
                    setMultX100(m);
                    playSound('click', 0.3);
                  }}
                >
                  <img src={it.image} alt={it.name} draggable={false} />
                  <span className="up-preset-mult">{dec >= 100 ? `${Math.round(dec)}x` : `${dec.toFixed(2)}x`}</span>
                  <span className="up-preset-name">{it.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <LiveBetsTable compact />
    </div>
  );
};
