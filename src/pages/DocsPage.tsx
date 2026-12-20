import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';

const DEFAULT_PUBLIC_CLIENT_SEED = '00000000000000000003e5a54c2898a18d262eb5860e696441f8a4ebbff03697';

const FAQ_ITEMS = [
  {
    q: 'How do I deposit Minecraft money into HugoGambling?',
    a: 'Open the Deposit page, select HUGOSMP, enter the in-game amount, copy the /pay command, and run it in-game using your linked Minecraft account. Gems are credited automatically.',
  },
  {
    q: 'How do withdrawals work?',
    a: 'Open the Withdraw page, choose your Minecraft server, enter the Gems amount, and click Withdraw. Our in-game Minecraft bank bot sends your in-game money directly to your linked Minecraft account.',
  },
  {
    q: 'Does HugoGambling use cryptocurrency or real money?',
    a: 'No! HugoGambling is 100% Minecraft in-game server economy only. There are zero cryptocurrency wallets, no crypto deposits/withdrawals, and no real-money transactions.',
  },
  {
    q: 'Are all games Provably Fair?',
    a: 'Yes! Every Case, Case Battle, Roulette, Crash, Jackpot, Coinflip, Blackjack, and Mines outcome is deterministically generated from a SHA-256 hashed Server Seed, your Client Seed (or EOS public hash), and an incrementing Nonce.',
  },
  {
    q: 'How does Rain work?',
    a: 'Every 30 minutes, the Rain pool drops in chat. Click JOIN RAIN during the active claim window and the pool is split evenly among participating players.',
  },
];

const PF_ALGORITHMS = [
  {
    id: 'cases',
    title: '1. Cases (Ticket Roll 1 – 100,000)',
    formula: `hash = HMAC_SHA256(key = serverSeed, msg = "\${clientSeed}:\${nonce}")\nroll = (parseInt(hash.slice(0, 15), 16) % 100000) + 1`,
    notes: 'Each item inside a case owns a contiguous ticket range inside 1..100,000 proportional to its drop rate.',
  },
  {
    id: 'battles',
    title: '2. Case Battles (Per-Round & Per-Seat Nonce)',
    formula: `nonce = roundIndex * totalSeats + seatIndex\nhash  = HMAC_SHA256(key = serverSeed, msg = "\${eosBlockHash}:\${nonce}")\nroll  = (parseInt(hash.slice(0, 15), 16) % 100000) + 1`,
    notes: 'Uses the public EOS block hash locked when the last player joins. Standard wins highest total, Crazy wins lowest total, Group splits total equally.',
  },
  {
    id: 'roulette',
    title: '3. Roulette (15-Slot Wheel)',
    formula: `hash   = HMAC_SHA256(key = serverSeed, msg = clientSeed)\nresult = parseInt(hash.substring(0, 8), 16) % 15\n// 0 = Gold (14x), 1..7 = Green (2x), 8..14 = Red (2x)`,
    notes: `Public clientSeed default: ${DEFAULT_PUBLIC_CLIENT_SEED}`,
  },
  {
    id: 'crash',
    title: '4. Crash (10% House Edge + Curve Shaping)',
    formula: `hash = HMAC_SHA256(key = serverSeed, msg = clientSeed)\nintVal = parseInt(hash.substring(0, 8), 16)\nraw = (2^32 / (intVal + 1)) * 0.90\nshaped = raw > 2 ? 2 * Math.pow(raw / 2, 0.6) : raw\ncrashPoint = Math.max(1.00, Math.floor(shaped * 100) / 100)`,
    notes: 'Growth follows payout(t) = e^(0.00006 * t_ms), with 10% house edge and shaped tail curve.',
  },
  {
    id: 'jackpot',
    title: '5. Jackpot (100 Tickets per 1 Gem)',
    formula: `hash = HMAC_SHA256(key = serverSeed, msg = eosBlockHash)\npercentage = (BigInt("0x" + hash) / 2^256) rounded to 7 decimals\nwinningTicket = Math.floor(totalTickets * percentage)`,
    notes: 'Every 1 Gem deposited grants 100 tickets. The winning ticket picks the owner cleanly with zero bias.',
  },
  {
    id: 'coinflip',
    title: '6. Coinflip (Fire vs Ice)',
    formula: `hash = HMAC_SHA256(key = serverSeed, msg = eosBlockHash)\nwinner = (parseInt(hash.charAt(1), 16) % 2 === 0) ? "ice" : "fire"`,
    notes: 'Uses the second hexadecimal nibble of the HMAC-SHA256 digest after locking the opponent & public EOS hash.',
  },
  {
    id: 'blackjack',
    title: '7. Blackjack (Infinite Provably Fair Deck + Side Bets)',
    formula: `hash = HMAC_SHA256(key = "\${serverSeed}-\${clientSeed}-\${nonce}-\${cardIndex}", msg = "")\ncard = deck52[parseInt(hash.slice(0, 8), 16) % 52]\n// Layout: 0=Player1, 1=Dealer1, 2=Player2, 3=Dealer2, 4+=Draws`,
    notes: 'Perfect Pairs pays 25x (Perfect) / 10x (Colored) / 5x (Mixed). 21+3 pays 100x (Suited Trips) / 40x (Straight Flush) / 30x (3-of-a-Kind) / 10x (Straight) / 4x (Flush).',
  },
  {
    id: 'mines',
    title: '8. Mines (25-Tile Fisher-Yates Byte Generator)',
    formula: `tiles = [0, 1, ..., 24]\n// Deterministic byte stream from HMAC_SHA256(serverSeed, "\${clientSeed}:\${nonce}:\${cursor}")\n// Fisher-Yates swap to pick exact mineCount unique indices`,
    notes: 'Payout multiplier = floor((0.97 * C(25, revealed) / C(25 - mines, revealed)) * 100) / 100.',
  },
  {
    id: 'towers',
    title: '9. Towers (8 Floors · 90% RTP)',
    formula: `rowHash = SHA256("\${serverSeed}-\${nonce}-\${clientSeed}-\${row}")\nrowTiles = secureShuffle(baseTiles[risk], rowHash) // row 0..7`,
    notes: 'Easy (2/3 safe, 1.5^N), Medium (1/2 safe, 2^N), Hard (1/3 safe, 3^N) × 0.90 RTP.',
  },
  {
    id: 'plinko',
    title: '10. Plinko (8–16 Rows · 95% RTP)',
    formula: `hash = SHA256("\${serverSeed}-\${nonce}-\${clientSeed}")\n// HMAC-SHA256 stream ("random-0", ...): bit = (uint32 / 2^32) < 0.5 ? 1 : 0\nbucket = sum(path)`,
    notes: 'Binomial probability table calibrated dynamically to exactly 95% RTP across Low, Medium, and High risk.',
  },
  {
    id: 'duels',
    title: '11. Dice Duels (EOS Public Seed · 00.00–99.99)',
    formula: `hash = SHA256("\${gameId}-\${serverSeed}-\${publicSeed}-\${seatIndex}")\nroll = parseInt(hash.slice(0, 8), 16) % 10000`,
    notes: 'Highest 4-digit roll wins 90% of the total pot. On an exact tie, the later seat index wins.',
  },
  {
    id: 'chicken',
    title: '12. Chicken (4 Modes · 95% RTP)',
    formula: `hash = SHA256("\${serverSeed}-\${nonce}-\${clientSeed}")\n// HMAC stream per lane d: surviveProb = (d === 0 ? 0.95 / step : 1 / step)`,
    notes: 'Easy (19 lanes, 19.6x), Medium (17 lanes, 1,117.2x), Hard (15 lanes, 15,193.92x), Expert (10 lanes, 181,060.88x).',
  },
  {
    id: 'upgrader',
    title: '13. Upgrader (1.10x–1000x · 90% RTP)',
    formula: `hash = SHA256("\${serverSeed}-\${nonce}-\${clientSeed}")\nroll = Math.floor((parseInt(hash.slice(0, 13), 16) / 2^52) * 1_000_000)`,
    notes: 'Win chance = floor(90,000,000 / multX100). Under wins if roll < chance; Over wins if roll >= 1,000,000 - chance.',
  },
  {
    id: 'slider',
    title: '14. Slider (0.00–100.00 · 95% RTP)',
    formula: `hash = SHA256("\${serverSeed}-\${nonce}-\${clientSeed}")\nroll = Math.floor((parseInt(hash.slice(0, 13), 16) / 2^52) * 10000)`,
    notes: 'Roll 0..9999 displayed as 00.00..99.99. Multiplier = floor(95,000,000 / chance) / 10000.',
  },
  {
    id: 'rps',
    title: '15. Rock Paper Scissors (0.95 × 2^N Streak)',
    formula: `hash = SHA256("\${serverSeed}-\${nonce}-\${clientSeed}-\${step}")\nhouse = ['rock','paper','scissors'][Math.floor((parseInt(hash.slice(0, 13), 16) / 2^52) * 3)]`,
    notes: 'Ties replay cleanly with no loss; each consecutive win doubles the payout starting at 1.90x.',
  },
  {
    id: 'keno',
    title: '16. Keno (10 Draws from 1–40 · Up to 50,000x)',
    formula: `pool = [1..40]; for n = 0..9:\n  hash = SHA256("\${serverSeed}-\${nonce}-\${clientSeed}-\${n}")\n  drawn.push(pool.splice(Math.floor((parseInt(hash.slice(0,13),16) / 2^52) * pool.length), 1)[0])`,
    notes: '10 unique numbers drawn without replacement; hypergeometric odds & full Low/Medium/High multiplier matrix.',
  },
];

export const DocsPage: React.FC = () => {
  const { pathname } = useLocation();
  const { user, apiFetch, toast, refreshUser } = useApp();
  const tab = pathname.includes('/faq')
    ? 'faq'
    : pathname.includes('/tos')
    ? 'tos'
    : pathname.includes('/privacy')
    ? 'privacy'
    : 'provably';

  const [newClientSeed, setNewClientSeed] = useState('');
  const [vGame, setVGame] = useState('cases');
  const [vServerSeed, setVServerSeed] = useState('');
  const [vClientSeed, setVClientSeed] = useState('');
  const [vNonce, setVNonce] = useState('1');
  const [vMines, setVMines] = useState('3');
  const [vSlots, setVSlots] = useState('2');
  const [vRounds, setVRounds] = useState('3');
  const [vTotalTickets, setVTotalTickets] = useState('100000');
  const [vResult, setVResult] = useState<any>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [openAlgo, setOpenAlgo] = useState<string | null>('cases');

  async function rotateSeeds() {
    try {
      await apiFetch('/api/fair/rotate', {
        method: 'POST',
        body: JSON.stringify({ clientSeed: newClientSeed }),
      });
      setNewClientSeed('');
      await refreshUser();
      toast('Seeds rotated! Previous server seed is now revealed below.', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function verifyOutcome() {
    if (!vServerSeed.trim()) return toast('Enter an un-hashed server seed to verify.', 'error');
    try {
      const d = await apiFetch('/api/fair/verify', {
        method: 'POST',
        body: JSON.stringify({
          game: vGame,
          serverSeed: vServerSeed.trim(),
          clientSeed: vClientSeed.trim() || undefined,
          nonce: Number(vNonce),
          mines: Number(vMines),
          slots: Number(vSlots),
          rounds: Number(vRounds),
          totalTickets: Number(vTotalTickets),
        }),
      });
      setVResult(d);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  return (
    <div className="fadein" style={{ width: '100%', maxWidth: 1020, padding: '28px 0', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Docs Top Tab Switcher */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {[
          { id: 'faq', label: 'FAQ', to: '/docs/faq' },
          { id: 'provably', label: 'Provably Fair', to: '/docs/provably' },
          { id: 'tos', label: 'Terms Of Service', to: '/docs/tos' },
          { id: 'privacy', label: 'Privacy Policy', to: '/docs/privacy' },
        ].map((t) => (
          <Link
            key={t.id}
            to={t.to}
            className={tab === t.id ? 'bevel-gold' : 'bevel'}
            style={{ height: 36, padding: '0 18px', display: 'flex', alignItems: 'center', fontSize: 13, fontWeight: 700 }}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {/* PROVABLY FAIR */}
      {tab === 'provably' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ padding: 24, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>PROVABLY FAIR SEED PAIR</h1>
            <p style={{ fontSize: 13, color: '#ADA3EF', lineHeight: 1.55 }}>
              Every single game mode uses verifiable HMAC-SHA256 cryptography. Rotate your active seed pair anytime to
              reveal your previous un-hashed Server Seed and verify every roll below.
            </p>

            {user && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                  <div style={{ background: '#1D183C', padding: 12, borderRadius: 6, border: '1px solid #3E3771' }}>
                    <p style={{ fontSize: 11, color: '#9F9AC8', fontWeight: 700 }}>ACTIVE SERVER SEED (SHA-256 HASH)</p>
                    <p style={{ fontSize: 12, fontFamily: 'monospace', wordBreak: 'break-all', marginTop: 4 }}>{user.serverSeedHash}</p>
                  </div>
                  <div style={{ background: '#1D183C', padding: 12, borderRadius: 6, border: '1px solid #3E3771' }}>
                    <p style={{ fontSize: 11, color: '#9F9AC8', fontWeight: 700 }}>ACTIVE CLIENT SEED · NONCE #{user.nonce}</p>
                    <p style={{ fontSize: 13, fontFamily: 'monospace', marginTop: 4 }}>{user.clientSeed}</p>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <input
                    value={newClientSeed}
                    onChange={(e) => setNewClientSeed(e.target.value)}
                    placeholder="New client seed (optional — auto-generated if blank)"
                    style={{ flex: 1, minWidth: 200, height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 12px', fontFamily: 'Geogrotesque Wide, sans-serif' }}
                  />
                  <button className="bevel-gold" style={{ height: 40, padding: '0 22px', fontSize: 13 }} onClick={rotateSeeds}>
                    ROTATE SEEDS
                  </button>
                </div>

                {user.previousSeeds?.length > 0 && (
                  <div style={{ marginTop: 6 }}>
                    <p style={{ fontSize: 12, fontWeight: 700, color: '#FCA31E', marginBottom: 6 }}>REVEALED PREVIOUS SEEDS</p>
                    {user.previousSeeds.slice(0, 5).map((s: any, idx: number) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          fontSize: 11,
                          fontFamily: 'monospace',
                          background: '#1A1635',
                          padding: 8,
                          borderRadius: 4,
                          marginBottom: 6,
                          color: '#D3CEF5',
                        }}
                      >
                        <span style={{ flex: 1, wordBreak: 'break-all' }}>
                          Seed: {s.serverSeed} | Client: {s.clientSeed} | Nonces: {s.nonce}
                        </span>
                        <button
                          className="bevel-light"
                          style={{ height: 24, padding: '0 10px', fontSize: 10, flexShrink: 0 }}
                          onClick={() => {
                            setVServerSeed(s.serverSeed);
                            setVClientSeed(s.clientSeed || '');
                            setVNonce(String(Math.max(1, s.nonce || 1)));
                          }}
                        >
                          LOAD
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Interactive 8-Game Outcome Verifier */}
          <div style={{ padding: 24, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>8-GAME OUTCOME VERIFIER</h2>
              {(vGame === 'crash' || vGame === 'roulette') && (
                <button
                  className="bevel"
                  style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                  onClick={() => setVClientSeed(DEFAULT_PUBLIC_CLIENT_SEED)}
                >
                  USE PUBLIC CLIENT SEED
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
              <select
                value={vGame}
                onChange={(e) => {
                  setVGame(e.target.value);
                  setVResult(null);
                }}
                style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px', fontWeight: 700 }}
              >
                <option value="cases">Cases (1–100,000)</option>
                <option value="battles">Case Battles</option>
                <option value="roulette">Roulette (0–14)</option>
                <option value="crash">Crash (10% Edge)</option>
                <option value="jackpot">Jackpot (Tickets)</option>
                <option value="coinflip">Coinflip (Fire/Ice)</option>
                <option value="blackjack">Blackjack (+ Side Bets)</option>
                <option value="mines">Mines (5×5 Grid)</option>
                <option value="towers">Towers (8 Floors)</option>
                <option value="plinko">Plinko (8–16 Rows)</option>
                <option value="duels">Dice Duels (EOS)</option>
                <option value="chicken">Chicken (Highway)</option>
                <option value="upgrader">Upgrader (1.1x–1000x)</option>
                <option value="slider">Slider (0.00–100.00)</option>
                <option value="rps">Rock Paper Scissors</option>
                <option value="keno">Keno (8×5 Grid)</option>
              </select>

              <input
                value={vServerSeed}
                onChange={(e) => setVServerSeed(e.target.value)}
                placeholder="Un-hashed Server Seed"
                style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px' }}
              />
              <input
                value={vClientSeed}
                onChange={(e) => setVClientSeed(e.target.value)}
                placeholder={vGame === 'crash' || vGame === 'roulette' ? 'Client Seed (default public)' : 'Client Seed / EOS Hash'}
                style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px' }}
              />
              {['cases', 'blackjack', 'mines', 'towers', 'plinko', 'chicken', 'upgrader', 'slider', 'rps', 'keno'].includes(vGame) && (
                <input
                  value={vNonce}
                  onChange={(e) => setVNonce(e.target.value)}
                  placeholder="Nonce"
                  type="number"
                  style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px' }}
                />
              )}
              {vGame === 'mines' && (
                <input
                  value={vMines}
                  onChange={(e) => setVMines(e.target.value)}
                  placeholder="Mines (1-24)"
                  type="number"
                  min={1}
                  max={24}
                  style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px' }}
                />
              )}
              {vGame === 'battles' && (
                <>
                  <input
                    value={vSlots}
                    onChange={(e) => setVSlots(e.target.value)}
                    placeholder="Seats (2-4)"
                    type="number"
                    min={2}
                    max={4}
                    style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px' }}
                  />
                  <input
                    value={vRounds}
                    onChange={(e) => setVRounds(e.target.value)}
                    placeholder="Rounds (1-50)"
                    type="number"
                    min={1}
                    max={50}
                    style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px' }}
                  />
                </>
              )}
              {vGame === 'jackpot' && (
                <input
                  value={vTotalTickets}
                  onChange={(e) => setVTotalTickets(e.target.value)}
                  placeholder="Total Tickets"
                  type="number"
                  style={{ height: 40, borderRadius: 4, border: '1px solid #423B78', background: '#1D183C', color: '#fff', padding: '0 10px' }}
                />
              )}
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button className="bevel-purple" style={{ height: 38, padding: '0 20px', fontSize: 13 }} onClick={verifyOutcome}>
                VERIFY RESULT
              </button>
              <button
                className="bevel"
                style={{ height: 38, padding: '0 16px', fontSize: 12 }}
                onClick={() => {
                  setVServerSeed('a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff');
                  setVClientSeed(vGame === 'crash' || vGame === 'roulette' ? DEFAULT_PUBLIC_CLIENT_SEED : 'hugogambling-demo-seed');
                  setVNonce('1');
                }}
              >
                FILL SAMPLE SEEDS
              </button>
            </div>

            {vResult && (
              <pre style={{ background: '#161230', padding: 14, borderRadius: 6, fontSize: 12, color: '#59E878', overflowX: 'auto', margin: 0 }}>
                {JSON.stringify(vResult, null, 2)}
              </pre>
            )}
          </div>

          {/* All 8 Provably Fair Algorithms Reference Accordions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ margin: '4px 0', fontSize: 18, fontWeight: 800 }}>ALL 8 GAME ALGORITHMS</h2>
            {PF_ALGORITHMS.map((alg) => (
              <div key={alg.id} style={{ borderRadius: 8, background: '#262147', border: '1px solid #3E3771', overflow: 'hidden' }}>
                <button
                  onClick={() => setOpenAlgo(openAlgo === alg.id ? null : alg.id)}
                  style={{
                    width: '100%',
                    padding: '14px 18px',
                    background: 'none',
                    border: 'none',
                    color: '#fff',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontFamily: 'Geogrotesque Wide, sans-serif',
                    fontWeight: 700,
                    fontSize: 14,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>{alg.title}</span>
                  <span className="gold">{openAlgo === alg.id ? '−' : '+'}</span>
                </button>
                {openAlgo === alg.id && (
                  <div style={{ padding: '0 18px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <pre style={{ background: '#161230', padding: 12, borderRadius: 6, fontSize: 12, color: '#FCA31E', overflowX: 'auto', margin: 0, lineHeight: 1.55 }}>
                      {alg.formula}
                    </pre>
                    <p style={{ fontSize: 12, color: '#C6BFEF', lineHeight: 1.5 }}>{alg.notes}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FAQ (100% Crypto-Free) */}
      {tab === 'faq' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h1 style={{ margin: '0 0 8px', fontSize: 24, fontWeight: 800 }}>FREQUENTLY ASKED QUESTIONS</h1>
          {FAQ_ITEMS.map((item, idx) => (
            <div key={idx} style={{ borderRadius: 8, background: '#262147', border: '1px solid #3E3771', overflow: 'hidden' }}>
              <button
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                style={{ width: '100%', padding: '16px 20px', background: 'none', border: 'none', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: 'Geogrotesque Wide, sans-serif', fontWeight: 700, fontSize: 15, cursor: 'pointer', textAlign: 'left' }}
              >
                <span>{item.q}</span>
                <span className="gold">{openFaq === idx ? '−' : '+'}</span>
              </button>
              {openFaq === idx && (
                <div style={{ padding: '0 20px 18px', color: '#C6BFEF', fontSize: 13, lineHeight: 1.65 }}>
                  {item.a}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* TERMS OF SERVICE (100% Crypto-Free) */}
      {tab === 'tos' && (
        <div style={{ padding: 26, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 16, lineHeight: 1.7, color: '#D3CEF5', fontSize: 13 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#fff' }}>TERMS OF SERVICE</h1>
          <div>
            <h3 className="gold">1. Use of Website</h3>
            <p>HugoGambling is a community entertainment website built for Minecraft SMP players. By using this platform, you agree to abide by fair play rules and never exploit bugs or abuse multi-accounting.</p>
          </div>
          <div>
            <h3 className="gold">2. Virtual In-Game Gems</h3>
            <p>Gems are virtual points exclusively exchanged with the supported Minecraft server (HugoSMP). Gems have no real-world monetary value and cannot be exchanged for fiat currency or cryptocurrency.</p>
          </div>
          <div>
            <h3 className="gold">3. Minecraft Deposits &amp; Withdrawals</h3>
            <p>Deposits must be sent in-game from your exact linked Minecraft username to the official server bank bot listed on the Deposit page. Withdrawals are delivered in-game to your linked Minecraft account.</p>
          </div>
          <div>
            <h3 className="gold">4. Mojang Disclaimer</h3>
            <p>HugoGambling is not affiliated with, endorsed by, or associated with Mojang AB or Microsoft.</p>
          </div>
        </div>
      )}

      {/* PRIVACY POLICY (100% Crypto-Free) */}
      {tab === 'privacy' && (
        <div style={{ padding: 26, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 16, lineHeight: 1.7, color: '#D3CEF5', fontSize: 13 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#fff' }}>PRIVACY POLICY</h1>
          <div>
            <h3 className="gold">Information We Collect</h3>
            <p>We store only your chosen Minecraft username, hashed password, virtual Gems balance, game history, Provably Fair seeds, and Minecraft in-game deposit/withdrawal logs required to credit your server balance.</p>
          </div>
          <div>
            <h3 className="gold">How We Use Information</h3>
            <p>Your Minecraft username is matched against our Minecraft Server Bridge to credit `/pay` deposits and deliver `/eco give` withdrawals accurately. We never sell user data.</p>
          </div>
          <div>
            <h3 className="gold">Zero Financial or Blockchain Data</h3>
            <p>HugoGambling does not collect credit cards, bank details, or cryptocurrency wallet addresses.</p>
          </div>
        </div>
      )}
    </div>
  );
};
