// Per-route SEO metadata (adapted from ROUTES_AND_FEATURES.md — 100% Minecraft / Zero Crypto)

interface SeoEntry {
  title: string;
  description: string;
}

const ROUTE_SEO: Array<{ match: (p: string) => boolean; seo: SeoEntry }> = [
  {
    match: (p) => p === '/',
    seo: {
      title: 'HugoGambling | HugoSMP Casino - Crash, Cases, Mines & More',
      description:
        'HugoGambling is the Minecraft casino for HugoSMP players. Deposit in-game money with /pay, play crash, case battles, mines, blackjack, roulette and more.',
    },
  },
  {
    match: (p) => p === '/crash',
    seo: {
      title: 'Crash | HugoGambling Minecraft Casino',
      description: 'Play Provably Fair Ender Dragon Crash on HugoGambling with HugoSMP Gems.',
    },
  },
  {
    match: (p) => p === '/roulette',
    seo: {
      title: 'Roulette | HugoGambling Minecraft Casino',
      description: 'Spin the 15-tile Totem Roulette wheel (2x Green, 2x Red, 14x Gold H) on HugoGambling.',
    },
  },
  {
    match: (p) => p === '/coinflip',
    seo: {
      title: 'Coinflip | HugoGambling Minecraft Casino',
      description: 'Play 1v1 Fire vs Ice Coinflip battles against players or bots on HugoGambling.',
    },
  },
  {
    match: (p) => p === '/jackpot',
    seo: {
      title: 'Jackpot | HugoGambling Minecraft Casino',
      description: 'Join the multiplayer HugoGambling Jackpot pot and win big with Provably Fair tickets.',
    },
  },
  {
    match: (p) => p === '/mines',
    seo: {
      title: 'Mines | HugoGambling Minecraft Casino',
      description: 'Uncover emerald gems on the 5x5 HugoGambling Mines grid and cash out before hitting a bomb.',
    },
  },
  {
    match: (p) => p === '/blackjack',
    seo: {
      title: 'Blackjack | HugoGambling Minecraft Casino',
      description: 'Play Provably Fair Blackjack with Perfect Pairs, 21+3 side bets, 4-hand splits & insurance.',
    },
  },
  {
    match: (p) => p === '/cases' || p.startsWith('/cases/'),
    seo: {
      title: 'Minecraft Cases | HugoGambling',
      description: 'Open 35 custom Minecraft loot cases with live drops, multi-open, and Provably Fair rolls.',
    },
  },
  {
    match: (p) => p === '/battles' || p.startsWith('/battle'),
    seo: {
      title: 'Case Battles | HugoGambling',
      description: 'Create or join 1v1, 1v1v1, 1v1v1v1, 2v2, Crazy & Group Minecraft Case Battles on HugoGambling.',
    },
  },
  { match: (p) => p === '/towers', seo: { title: 'Towers | HugoGambling Minecraft Casino', description: 'Climb 8 floors of hidden Emeralds & TNT on HugoGambling Towers up to 5,904.90x.' } },
  { match: (p) => p === '/plinko', seo: { title: 'Plinko | HugoGambling Minecraft Casino', description: 'Drop balls down an 8–16 row SVG Plinko pegboard with 95% RTP on HugoGambling.' } },
  { match: (p) => p === '/duels' || p.startsWith('/duels/'), seo: { title: 'Dice Duels | HugoGambling Minecraft Casino', description: 'Battle 2–5 players or bots in live 4-digit slot-reel Dice Duels on HugoGambling.' } },
  { match: (p) => p === '/chicken', seo: { title: 'Chicken | HugoGambling Minecraft Casino', description: 'Cross the 2D Canvas highway past 56 speeding cars across 4 risk modes on HugoGambling.' } },
  { match: (p) => p === '/upgrader', seo: { title: 'Upgrader | HugoGambling Minecraft Casino', description: 'Spin the target wheel from 1.10x to 1,000x across 50 Minecraft 1.21 items on HugoGambling.' } },
  { match: (p) => p === '/slider', seo: { title: 'Slider | HugoGambling Minecraft Casino', description: 'Play Over/Under Slider (0.00–100.00) with 95% RTP on HugoGambling.' } },
  { match: (p) => p === '/rps' || p.startsWith('/rps/'), seo: { title: 'Rock Paper Scissors | HugoGambling', description: 'Battle 1v1 Best-of-Three Rock Paper Scissors with pixel hands on HugoGambling.' } },
  { match: (p) => p === '/keno', seo: { title: 'Keno | HugoGambling Minecraft Casino', description: 'Pick 1–10 numbers on the 8×5 Keno grid up to 50,000x on HugoGambling.' } },
  { match: (p) => p === '/pool' || p.startsWith('/pool/'), seo: { title: '8-Ball Pool | HugoGambling Minecraft Casino', description: 'Play 1v1 8-Ball Pool with real 3D spin physics against players or bots on HugoGambling.' } },
  { match: (p) => p === '/russian-roulette' || p.startsWith('/russian-roulette/'), seo: { title: 'Russian Roulette | HugoGambling', description: '6-chamber 1v1 Minecraft Russian Roulette duels with Pass mechanic on HugoGambling.' } },
  { match: (p) => p === '/uno' || p.startsWith('/uno/'), seo: { title: 'UNO 1v1 | HugoGambling Minecraft Casino', description: 'Play classic 1v1 108-card UNO against players or bots for 1.88x Gems on HugoGambling.' } },
  { match: (p) => p === '/moles', seo: { title: 'Moles | HugoGambling Minecraft Casino', description: 'Whack hidden moles across 7 holes & 8 climbing levels up to 1,000x on HugoGambling.' } },
  { match: (p) => p === '/slide', seo: { title: 'Slide | HugoGambling Minecraft Casino', description: 'Glide the 41-card multiplier strip from 1.01x to 1,000x with 94% RTP on HugoGambling.' } },
  {
    match: (p) => p === '/deposit',
    seo: {
      title: 'Deposit In-Game Money | HugoGambling',
      description: 'Deposit HugoSMP in-game money via /pay or redeem Minecraft Gem gift cards.',
    },
  },
  {
    match: (p) => p === '/withdraw',
    seo: {
      title: 'Withdraw In-Game Money | HugoGambling',
      description: 'Withdraw your HugoGambling Gems directly back to your HugoSMP Minecraft account.',
    },
  },
  {
    match: (p) => p === '/leaderboard',
    seo: {
      title: 'Leaderboard | HugoGambling',
      description: 'Compete on the Daily & Weekly HugoGambling Minecraft wager leaderboards for Gem prizes.',
    },
  },
  {
    match: (p) => p === '/affiliates',
    seo: {
      title: 'Affiliates | HugoGambling',
      description: 'Share your HugoGambling referral code and earn Gem commission on every wager.',
    },
  },
  {
    match: (p) => p.startsWith('/docs') || ['/provably', '/faq', '/tos', '/privacy'].includes(p),
    seo: {
      title: 'Provably Fair & Docs | HugoGambling',
      description: 'Verify every game roll with HugoGambling Provably Fair algorithms, FAQ, and Terms.',
    },
  },
  {
    match: (p) => p.startsWith('/profile') || ['/transactions', '/history', '/settings'].includes(p),
    seo: {
      title: 'Profile & Settings | HugoGambling',
      description: 'Manage your HugoGambling Minecraft profile, transactions, bet history, sessions, and audio.',
    },
  },
  {
    match: (p) => p.startsWith('/admin'),
    seo: {
      title: 'Admin Panel | HugoGambling',
      description: 'HugoGambling Minecraft Server Administration, HugoBot Manager, Feature Toggles & Cashier.',
    },
  },
  {
    match: (p) => p.startsWith('/transcript/'),
    seo: {
      title: 'Support Transcript | HugoGambling',
      description: 'Saved HugoGambling live support transcript.',
    },
  },
];

export function applyRouteSeo(pathname: string): void {
  const entry = ROUTE_SEO.find((r) => r.match(pathname))?.seo || ROUTE_SEO[0].seo;
  document.title = entry.title;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', entry.description);
}
