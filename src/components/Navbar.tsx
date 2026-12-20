import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, HOUSE_GAMES, mcAvatarUrl } from '../utils/format';
import { HugoEmblem3D } from './HugoBrand';
import './Navbar.css';

export const Navbar: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    loading,
    totalSiteWagered,
    minecraftServers,
    mobileChatOpen,
    setMobileChatOpen,
    setAuthModalOpen,
    setRewardsModalOpen,
    setFreeCoinsModalOpen,
    logout,
    apiFetch,
    refreshUser,
    sfxMuted,
    toggleSfxMute,
  } = useApp();

  const [gamesOpen, setGamesOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [notiOpen, setNotiOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [winFlash, setWinFlash] = useState(false);
  const prevBalRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    const cur = user?.balance ?? null;
    if (cur !== null && prevBalRef.current !== null && cur > prevBalRef.current) {
      setWinFlash(true);
      const t = setTimeout(() => setWinFlash(false), 900);
      prevBalRef.current = cur;
      return () => clearTimeout(t);
    }
    prevBalRef.current = cur;
  }, [user?.balance]);

  const closeAll = () => {
    setGamesOpen(false);
    setWalletOpen(false);
    setNotiOpen(false);
    setUserOpen(false);
    setMobileMenuOpen(false);
  };

  const primarySrv = minecraftServers[0];
  const mcEquivalent =
    user && primarySrv
      ? Math.floor((user.balance / 1_000_000) * primarySrv.moneyPerMillionGems)
      : user?.balance || 0;

  async function deleteNoti(id: string) {
    try {
      await apiFetch(`/api/notifications/${id}`, { method: 'DELETE' });
      refreshUser();
    } catch {
      // ignore
    }
  }

  return (
    <>
      <header className="nb-wrap">
        {/* Top Utility Row */}
        <div className="nb-header">
          <div className="nb-content">
            <div className="nb-totalbets">
              <img src="/assets/icons/coin.png" height={15} alt="" />
              <p>
                <span className="gold">{formatGems(totalSiteWagered)}</span> WAGERED
              </p>
            </div>

            <button
              className="nb-rewards-btn"
              onClick={() => {
                closeAll();
                if (!user) setAuthModalOpen(true);
                else setRewardsModalOpen(true);
              }}
            >
              <img src="/assets/icons/rakeback.svg" height={12} width={10} alt="" />
              <span>REWARDS</span>
            </button>

            <div className="nb-extralinks">
              <Link className="nb-link leaderboard" to="/leaderboard" onClick={closeAll}>
                LEADERBOARD
              </Link>
              <Link className="nb-link affiliates" to="/affiliates" onClick={closeAll}>
                AFFILIATES
              </Link>
              <Link className="nb-link" to="/docs/provably" onClick={closeAll}>
                FAIRNESS
              </Link>
              <Link className="nb-link" to="/docs/faq" onClick={closeAll}>
                FAQ
              </Link>
              <Link className="nb-link" to="/docs/tos" onClick={closeAll}>
                TOS
              </Link>
              <Link className="nb-link" to="/docs/privacy" onClick={closeAll}>
                PRIVACY
              </Link>
              {user?.role === 'OWNER' && (
                <Link className="nb-link admin" to="/admin" onClick={closeAll}>
                  ADMIN
                </Link>
              )}
              {user?.role === 'OWNER' && (
                <button className="nb-link logout" onClick={logout}>
                  LOGOUT
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Main Row */}
        <div className="nb-main">
          <div className="nb-content between">
            <div className="nb-mobile-logo" onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>
              <HugoEmblem3D size={38} interactive={false} />
            </div>

            <div className="nb-left">
              <button
                className="bevel-gold nb-home"
                aria-label="Home"
                onClick={() => {
                  closeAll();
                  navigate('/');
                }}
              />

              <div className="nb-games-wrap">
                <button
                  className={`bevel nb-games-btn ${gamesOpen ? 'active' : ''}`}
                  onClick={() => {
                    const next = !gamesOpen;
                    closeAll();
                    setGamesOpen(next);
                  }}
                >
                  <svg className="nb-cube" width="18" height="20" viewBox="0 0 19 22" fill="#B09BEC">
                    <path d="M0 6.75V10.72L3.62 12.81V8.62L0.01 6.54C0 6.61 0 6.68 0 6.75Z" />
                    <path d="M4.81 13.49L8.43 15.58V11.4L4.81 9.31V13.49Z" />
                    <path d="M9.02 6.19L5.4 8.28L9.02 10.37L12.65 8.28L9.02 6.19Z" />
                    <path d="M9.62 15.58L13.24 13.49V9.31L9.62 11.4V15.58Z" />
                    <path d="M18.04 6.54L14.43 8.62V12.81L18.05 10.72V6.75C18.05 6.68 18.05 6.61 18.04 6.54Z" />
                    <path d="M13.84 3.41L10.21 5.5L13.84 7.59L17.27 5.4L13.84 3.41Z" />
                    <path d="M8.84 0.54L5.4 2.54L9.02 4.63L12.65 2.54L9.21 0.54C9.1 0.48 8.95 0.48 8.84 0.54Z" />
                  </svg>
                  <span>GAMES</span>
                  <svg
                    width="8"
                    height="6"
                    viewBox="0 0 7 5"
                    fill="none"
                    style={{ transform: gamesOpen ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }}
                  >
                    <path d="M3.5 4.8L0.2 1.2H6.8L3.5 4.8Z" fill="#9489DB" />
                  </svg>
                </button>

                {gamesOpen && (
                  <div className="nb-games-dd">
                    <div className="nb-games-grid">
                      {HOUSE_GAMES.map((g) => (
                        <Link
                          key={g.key}
                          to={g.path}
                          className="nb-game-card"
                          style={{ backgroundImage: `url(${g.img})` }}
                          onClick={closeAll}
                        >
                          <div className="nb-game-name">{g.title}</div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Center Balance + Wallet (100% Gems & Minecraft Server Money — Zero Fiat / Zero Crypto) */}
            {user && (
              <div className={`nb-balance ${winFlash ? 'win-flash' : ''}`}>
                <div
                  className="nb-bal-hover"
                  title="Hover to see in-game HugoSMP $ equivalent"
                  onClick={() => navigate('/deposit')}
                >
                  <div className="nb-bal-gems">
                    <img src="/assets/icons/coin.png" height={18} width={18} alt="" />
                    <span>{formatGems(user.balance)}</span>
                  </div>
                  <div className="nb-bal-mc">
                    <img src="/assets/icons/hugosmp.png" height={16} alt="" />
                    <span>{formatGems(mcEquivalent)} $</span>
                  </div>
                </div>

                <button
                  className="nb-wallet-btn"
                  aria-label="Deposit & Withdraw"
                  onClick={() => {
                    const next = !walletOpen;
                    closeAll();
                    setWalletOpen(next);
                  }}
                >
                  <img src="/assets/icons/wallet.svg" height={16} width={17} alt="" />
                </button>

                {walletOpen && (
                  <div className="nb-wallet-dd">
                    <Link to="/deposit" className="user-dropdown-link gold" onClick={closeAll}>
                      <img src="/assets/icons/coin.png" height={13} alt="" />
                      <span>Deposit (MC)</span>
                    </Link>
                    <Link to="/withdraw" className="user-dropdown-link" onClick={closeAll}>
                      <img src="/assets/icons/cart.svg" height={13} alt="" />
                      <span>Withdraw (MC)</span>
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* Right Controls */}
            <div className="nb-right">
              <button
                className="nb-noti-btn"
                aria-label={sfxMuted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
                title={sfxMuted ? 'Sound Muted (Click to unmute)' : 'Sound On (Click to mute)'}
                onClick={toggleSfxMute}
                style={{ opacity: sfxMuted ? 0.45 : 1 }}
              >
                {sfxMuted ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ADA3EF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                    <line x1="23" y1="9" x2="17" y2="15" />
                    <line x1="17" y1="9" x2="23" y2="15" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FCA31E" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                  </svg>
                )}
              </button>
              {user ? (
                <>
                  <button
                    className="nb-noti-btn"
                    aria-label="Notifications"
                    onClick={() => {
                      const next = !notiOpen;
                      closeAll();
                      setNotiOpen(next);
                    }}
                  >
                    <img src="/assets/icons/bell.svg" height={19} width={17} alt="" />
                    {(user.notifications?.length || 0) > 0 && (
                      <span className="nb-noti-alert">{user.notifications.length}</span>
                    )}
                  </button>

                  {notiOpen && (
                    <div className="nb-noti-dd">
                      {!user.notifications?.length ? (
                        <p style={{ textAlign: 'center', color: '#9A90D1', padding: 20, fontSize: 13 }}>
                          No notifications yet.
                        </p>
                      ) : (
                        user.notifications.map((n: any) => (
                          <div key={n.id} className="nb-noti-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                              <span className="gold bold" style={{ fontSize: 11 }}>{n.title}</span>
                              <button
                                onClick={() => deleteNoti(n.id)}
                                style={{ background: 'none', border: 'none', color: '#ADA3EF', cursor: 'pointer', fontSize: 11 }}
                              >
                                ✕
                              </button>
                            </div>
                            <p style={{ color: '#D3CEF5', fontSize: 12 }}>
                              {n.message || (
                                <>
                                  {n.from ? `${n.from} tipped you ` : ''}
                                  <strong className="white">{formatGems(n.amount)} Gems</strong>
                                </>
                              )}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  <button
                    className="nb-user-btn"
                    onClick={() => {
                      const next = !userOpen;
                      closeAll();
                      setUserOpen(next);
                    }}
                  >
                    <div className="nb-avatar-frame">
                      <img
                        src={mcAvatarUrl(user.username, 64)}
                        onError={(e) => ((e.target as HTMLImageElement).src = '/assets/icons/anon.png')}
                        height={34}
                        width={34}
                        style={{ borderRadius: 3 }}
                        alt={user.username}
                      />
                    </div>
                    <svg
                      width="8"
                      height="6"
                      viewBox="0 0 7 5"
                      fill="none"
                      style={{ transform: userOpen ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }}
                    >
                      <path d="M3.5 4.8L0.2 1.2H6.8L3.5 4.8Z" fill="#ADA3EF" />
                    </svg>
                  </button>

                  {userOpen && (
                    <div className="nb-user-dd">
                      <Link to="/profile/transactions" className="user-dropdown-link" onClick={closeAll}>
                        <img src="/assets/icons/user.svg" height={12} alt="" /> Profile
                      </Link>
                      <Link to="/profile/transactions" className="user-dropdown-link" onClick={closeAll}>
                        <img src="/assets/icons/transactions.svg" height={12} alt="" /> Transactions
                      </Link>
                      <Link to="/profile/history" className="user-dropdown-link" onClick={closeAll}>
                        <img src="/assets/icons/history.svg" height={12} alt="" /> History
                      </Link>
                      <Link to="/profile/settings" className="user-dropdown-link" onClick={closeAll}>
                        <img src="/assets/icons/settings.svg" height={12} alt="" /> Settings
                      </Link>
                      <button
                        className="user-dropdown-link gold"
                        onClick={() => {
                          closeAll();
                          setFreeCoinsModalOpen(true);
                        }}
                      >
                        <img src="/assets/icons/coin.png" height={12} alt="" /> Free Coins
                      </button>
                      {user.role === 'OWNER' && (
                        <Link to="/admin" className="user-dropdown-link" onClick={closeAll}>
                          <img src="/assets/icons/crown.svg" height={11} alt="" /> Admin Panel
                        </Link>
                      )}
                      {user.role === 'OWNER' && (
                        <button
                          className="user-dropdown-link"
                          onClick={() => {
                            closeAll();
                            logout();
                          }}
                        >
                          <img src="/assets/icons/signout.svg" height={11} alt="" /> Sign out
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                loading && (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#ADA3EF',
                      padding: '6px 10px',
                      borderRadius: 4,
                      background: 'rgba(90, 84, 153, 0.22)',
                      letterSpacing: '0.05em',
                    }}
                  >
                    CONNECTING...
                  </span>
                )
              )}
            </div>
          </div>
        </div>
        <div className="nb-bar" />
      </header>

      {/* Mobile Bottom Navbar */}
      <nav className="nb-bottom">
        <button
          className={`nb-bottom-btn ${mobileMenuOpen ? 'active' : ''}`}
          onClick={() => {
            setMobileMenuOpen((v) => !v);
            setMobileChatOpen(false);
          }}
        >
          <span>☰</span>
          <span>MENU</span>
        </button>
        <button
          className="nb-bottom-btn"
          onClick={() => {
            setMobileMenuOpen(false);
            setMobileChatOpen(false);
            navigate('/');
          }}
        >
          <img src="/assets/icons/cube.svg" height={16} alt="" />
          <span>GAMES</span>
        </button>
        <button
          className={`nb-bottom-btn ${mobileChatOpen ? 'active' : ''}`}
          onClick={() => {
            setMobileChatOpen(!mobileChatOpen);
            setMobileMenuOpen(false);
          }}
        >
          <span>💬</span>
          <span>CHAT</span>
        </button>
      </nav>

      {mobileMenuOpen && (
        <div
          style={{
            position: 'fixed',
            bottom: 66,
            left: 12,
            width: 220,
            background: '#26214A',
            border: '1px solid #3A336D',
            borderRadius: 6,
            padding: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            zIndex: 70,
          }}
        >
          <Link to="/deposit" className="user-dropdown-link gold" onClick={closeAll}>Deposit (Minecraft)</Link>
          <Link to="/withdraw" className="user-dropdown-link" onClick={closeAll}>Withdraw (Minecraft)</Link>
          <Link to="/leaderboard" className="user-dropdown-link" onClick={closeAll}>Leaderboard</Link>
          <Link to="/affiliates" className="user-dropdown-link" onClick={closeAll}>Affiliates</Link>
          <Link to="/docs/provably" className="user-dropdown-link" onClick={closeAll}>Provably Fair</Link>
          <Link to="/profile/transactions" className="user-dropdown-link" onClick={closeAll}>Profile</Link>
          {user?.role === 'OWNER' && (
            <Link to="/admin" className="user-dropdown-link" onClick={closeAll}>Admin Panel</Link>
          )}
        </div>
      )}
    </>
  );
};
