import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { Modals } from './components/Modals';
import { SupportWidget } from './components/SupportWidget';
import { SysDiagGate } from './components/SysDiagGate';
import { applyRouteSeo } from './utils/seo';
import { HomePage } from './pages/HomePage';

// Lazy-loaded route chunks for blazing-fast initial load & zero-lag navigation
const CrashPage = lazy(() => import('./pages/CrashPage').then((m) => ({ default: m.CrashPage })));
const RoulettePage = lazy(() => import('./pages/RoulettePage').then((m) => ({ default: m.RoulettePage })));
const CoinflipPage = lazy(() => import('./pages/CoinflipPage').then((m) => ({ default: m.CoinflipPage })));
const JackpotPage = lazy(() => import('./pages/JackpotPage').then((m) => ({ default: m.JackpotPage })));
const MinesPage = lazy(() => import('./pages/MinesPage').then((m) => ({ default: m.MinesPage })));
const BlackjackPage = lazy(() => import('./pages/BlackjackPage').then((m) => ({ default: m.BlackjackPage })));
const CasesPage = lazy(() => import('./pages/CasesPage').then((m) => ({ default: m.CasesPage })));
const CaseOpenPage = lazy(() => import('./pages/CaseOpenPage').then((m) => ({ default: m.CaseOpenPage })));
const BattlesPage = lazy(() => import('./pages/BattlesPage').then((m) => ({ default: m.BattlesPage })));
const CreateBattlePage = lazy(() => import('./pages/CreateBattlePage').then((m) => ({ default: m.CreateBattlePage })));
const BattleArenaPage = lazy(() => import('./pages/BattleArenaPage').then((m) => ({ default: m.BattleArenaPage })));
const TowersPage = lazy(() => import('./pages/TowersPage').then((m) => ({ default: m.TowersPage })));
const PlinkoPage = lazy(() => import('./pages/PlinkoPage').then((m) => ({ default: m.PlinkoPage })));
const DuelsPage = lazy(() => import('./pages/DuelsPage').then((m) => ({ default: m.DuelsPage })));
const ChickenPage = lazy(() => import('./pages/ChickenPage').then((m) => ({ default: m.ChickenPage })));
const UpgraderPage = lazy(() => import('./pages/UpgraderPage').then((m) => ({ default: m.UpgraderPage })));
const SliderPage = lazy(() => import('./pages/SliderPage').then((m) => ({ default: m.SliderPage })));
const RpsPage = lazy(() => import('./pages/RpsPage').then((m) => ({ default: m.RpsPage })));
const KenoPage = lazy(() => import('./pages/KenoPage').then((m) => ({ default: m.KenoPage })));
const MolesPage = lazy(() => import('./pages/MolesPage').then((m) => ({ default: m.MolesPage })));
const SlidePage = lazy(() => import('./pages/SlidePage').then((m) => ({ default: m.SlidePage })));
const RussianRoulettePage = lazy(() => import('./pages/RussianRoulettePage').then((m) => ({ default: m.RussianRoulettePage })));
const UnoPage = lazy(() => import('./pages/UnoPage').then((m) => ({ default: m.UnoPage })));
const PoolPage = lazy(() => import('./pages/PoolPage').then((m) => ({ default: m.PoolPage })));
const DepositPage = lazy(() => import('./pages/DepositPage').then((m) => ({ default: m.DepositPage })));
const WithdrawPage = lazy(() => import('./pages/WithdrawPage').then((m) => ({ default: m.WithdrawPage })));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage })));
const AffiliatesPage = lazy(() => import('./pages/AffiliatesPage').then((m) => ({ default: m.AffiliatesPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const DocsPage = lazy(() => import('./pages/DocsPage').then((m) => ({ default: m.DocsPage })));
const TranscriptPage = lazy(() => import('./pages/TranscriptPage').then((m) => ({ default: m.TranscriptPage })));
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const OwnerVaultPage = lazy(() => import('./pages/OwnerVaultPage'));

const RouteFallback: React.FC = () => (
  <div
    style={{
      minHeight: 360,
      width: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      color: '#ADA3EF',
    }}
  >
    <div
      style={{
        width: 34,
        height: 34,
        borderRadius: '50%',
        border: '3px solid rgba(173, 163, 239, 0.2)',
        borderTopColor: '#FCA31E',
        animation: 'spin 0.75s linear infinite',
      }}
    />
    <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.08em' }}>LOADING...</span>
  </div>
);

const NotFoundView: React.FC = () => {
  useEffect(() => {
    document.title = '404 Not Found | HugoGambling';
  }, []);
  return (
    <div
      className="fadein"
      style={{
        maxWidth: 460,
        margin: '90px auto',
        padding: '38px 28px',
        borderRadius: 14,
        background: 'rgba(38, 33, 71, 0.85)',
        border: '1px solid #3E3771',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 14,
      }}
    >
      <span style={{ fontSize: 52, fontWeight: 900, color: '#FCA31E', lineHeight: 1 }}>404</span>
      <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#fff' }}>Page Not Found</h1>
      <p style={{ margin: 0, fontSize: 13, color: '#ADA3EF', lineHeight: 1.5 }}>
        The page you are looking for does not exist or has been moved.
      </p>
      <Link
        to="/"
        className="bevel-gold"
        style={{ height: 38, padding: '0 22px', fontSize: 12, display: 'inline-flex', alignItems: 'center', marginTop: 6 }}
      >
        RETURN HOME
      </Link>
    </div>
  );
};

const OwnerAdminGuard: React.FC = () => {
  const { user, loading } = useApp();
  if (loading) return <RouteFallback />;
  if (user?.role !== 'OWNER') return <NotFoundView />;
  return <AdminPage />;
};

const RouteSeoSync: React.FC = () => {
  const { pathname } = useLocation();
  const { user } = useApp();
  useEffect(() => {
    if (pathname.startsWith('/admin') && user?.role !== 'OWNER') {
      document.title = '404 Not Found | HugoGambling';
      return;
    }
    if (pathname.startsWith('/vault')) {
      document.title = 'HugoGambling';
      return;
    }
    applyRouteSeo(pathname);
  }, [pathname, user?.role]);
  return null;
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <AppProvider>
        <RouteSeoSync />
        <div className="hr-app">
          <Sidebar />
          <div className="hr-center">
            <Navbar />
            <main className="hr-content">
              <div className="hr-bg-watermark" />
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/crash" element={<CrashPage />} />
                  <Route path="/roulette" element={<RoulettePage />} />
                  <Route path="/coinflip" element={<CoinflipPage />} />
                  <Route path="/jackpot" element={<JackpotPage />} />
                  <Route path="/mines" element={<MinesPage />} />
                  <Route path="/blackjack" element={<BlackjackPage />} />
                  <Route path="/cases" element={<CasesPage />} />
                  <Route path="/cases/:slug" element={<CaseOpenPage />} />
                  <Route path="/case/:slug" element={<CaseOpenPage />} />
                  <Route path="/battles" element={<BattlesPage />} />
                  <Route path="/battle/create" element={<CreateBattlePage />} />
                  <Route path="/battle/:id" element={<BattleArenaPage />} />
                  <Route path="/battle" element={<Navigate to="/battles" replace />} />
                  <Route path="/towers" element={<TowersPage />} />
                  <Route path="/plinko" element={<PlinkoPage />} />
                  <Route path="/duels" element={<DuelsPage />} />
                  <Route path="/duels/:id" element={<DuelsPage />} />
                  <Route path="/chicken" element={<ChickenPage />} />
                  <Route path="/upgrader" element={<UpgraderPage />} />
                  <Route path="/slider" element={<SliderPage />} />
                  <Route path="/rps" element={<RpsPage />} />
                  <Route path="/rps/:id" element={<RpsPage />} />
                  <Route path="/keno" element={<KenoPage />} />
                  <Route path="/moles" element={<MolesPage />} />
                  <Route path="/slide" element={<SlidePage />} />
                  <Route path="/russian-roulette" element={<RussianRoulettePage />} />
                  <Route path="/russian-roulette/:id" element={<RussianRoulettePage />} />
                  <Route path="/uno" element={<UnoPage />} />
                  <Route path="/uno/:id" element={<UnoPage />} />
                  <Route path="/pool" element={<PoolPage />} />
                  <Route path="/pool/:id" element={<PoolPage />} />
                  <Route path="/deposit" element={<DepositPage />} />
                  <Route path="/withdraw" element={<WithdrawPage />} />
                  <Route path="/leaderboard" element={<LeaderboardPage />} />
                  <Route path="/affiliates" element={<AffiliatesPage />} />
                  <Route path="/profile/*" element={<ProfilePage />} />
                  <Route path="/profile" element={<Navigate to="/profile/transactions" replace />} />
                  <Route path="/transactions" element={<Navigate to="/profile/transactions" replace />} />
                  <Route path="/history" element={<Navigate to="/profile/history" replace />} />
                  <Route path="/settings" element={<Navigate to="/profile/settings" replace />} />
                  <Route path="/docs/*" element={<DocsPage />} />
                  <Route path="/provably" element={<Navigate to="/docs/provably" replace />} />
                  <Route path="/faq" element={<Navigate to="/docs/faq" replace />} />
                  <Route path="/tos" element={<Navigate to="/docs/tos" replace />} />
                  <Route path="/privacy" element={<Navigate to="/docs/privacy" replace />} />
                  <Route path="/transcript/:token" element={<TranscriptPage />} />
                  <Route path="/vault/:secretPath" element={<OwnerVaultPage />} />
                  <Route path="/admin/*" element={<OwnerAdminGuard />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </main>
            <Footer />
          </div>
          <Modals />
          <SupportWidget />
          <SysDiagGate />
        </div>
      </AppProvider>
    </BrowserRouter>
  );
};

export default App;
