import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { HOUSE_GAMES, formatCountdown, mcBodyUrl, xpToLevel, levelToXp } from '../utils/format';
import { LevelBadge } from '../components/LevelBadge';
import { LiveBetsTable } from '../components/LiveBetsTable';
import './HomePage.css';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const { user, rain, minecraftServers, setAuthModalOpen, setRewardsModalOpen } = useApp();

  const [gamePage, setGamePage] = useState(0);
  const [selectedMethod, setSelectedMethod] = useState<string>('');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const pageSize = 6;
  const totalPages = Math.ceil(HOUSE_GAMES.length / pageSize);
  const maxPage = totalPages - 1;
  const pages = Array.from({ length: totalPages }, (_, idx) =>
    HOUSE_GAMES.slice(idx * pageSize, (idx + 1) * pageSize)
  );

  // Original HugoGambling prepends "0" to Math.floor(rain.amount) and dims trailing digits
  const rainDigits = [...('0' + String(Math.floor(rain.pool || 0)))];
  const rainLeft = Math.max(0, (rain.endsAt || now) - now);

  const claimableCount = user
    ? typeof user.claimableRewards === 'number'
      ? user.claimableRewards
      : (['instant', 'daily', 'weekly', 'monthly'] as const).filter((k) => {
          const amt = Math.floor(user.rakeback?.[k] || 0);
          if (amt < 100) return false;
          if (k === 'instant') return true;
          const details = user.rakebackDetails?.[k];
          if (details && typeof details.canClaim === 'boolean') return details.canClaim;
          return true;
        }).length
    : 0;

  const userXp = Math.max(0, Math.floor(user?.xp || 0));
  const userLevel = xpToLevel(userXp);
  const currLevelXp = levelToXp(userLevel);
  const nextLevelXp = userLevel >= 100 ? levelToXp(100) : levelToXp(userLevel + 1);
  const levelPct =
    userLevel >= 100
      ? 100
      : Math.max(0, Math.min(100, ((userXp - currLevelXp) / Math.max(1, nextLevelXp - currLevelXp)) * 100));

  const mcDepositMethods = [
    ...(minecraftServers.length
      ? minecraftServers.map((m) => ({ key: m.id, name: m.name.toUpperCase(), src: m.icon }))
      : [
          { key: 'hugosmp', name: 'HUGOSMP', src: '/assets/icons/hugosmp.png' },
        ]),
    { key: 'giftcard', name: 'GIFT CARD', src: '/assets/icons/cards.png' },
    { key: 'promo', name: 'PROMO CODE', src: '/assets/icons/fancycoin.png' },
  ];

  const pickedMethodObj = mcDepositMethods.find((m) => m.key === selectedMethod);

  return (
    <div className="hm-container fadein">
      {/* 1. Hero Banners (Rewards + Rain) */}
      <div className="hm-banners">
        <div className="hm-rewards-banner">
          <img
            className="hm-mascot"
            src={mcBodyUrl(user?.username || 'Steve', 150)}
            alt=""
            onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
          />

          <div className="hm-welcome">
            <p style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {user ? (
                <>
                  Welcome back, <span className="gold">{user.username}</span>
                </>
              ) : (
                <>
                  Welcome to <span className="gold">HugoGambling</span>
                </>
              )}
            </p>
            {user && (
              <div
                className="hm-level-prog"
                title={
                  userLevel >= 100
                    ? `MAX LEVEL 100 · ${userXp.toLocaleString()} XP`
                    : `${(userXp - currLevelXp).toLocaleString()} / ${(nextLevelXp - currLevelXp).toLocaleString()} XP to Level ${userLevel + 1}`
                }
              >
                <LevelBadge level={userLevel} />
                <div className="hm-level-track">
                  <div
                    className="hm-level-fill"
                    style={{ width: `${levelPct.toFixed(2)}%` }}
                  />
                </div>
                <LevelBadge level={Math.min(100, userLevel + 1)} />
              </div>
            )}
          </div>

          <div className="hm-rewards-col">
            <img src="/assets/art/rewards.png" alt="Rewards Chest" />
            {user ? (
              <p>
                <span className="gold">{claimableCount}</span> REWARDS
              </p>
            ) : (
              <p style={{ fontSize: 14 }}>
                <span className="gold">EARN</span> REWARDS
              </p>
            )}
            <button
              type="button"
              className="hm-claim-btn"
              onClick={() => (user ? setRewardsModalOpen(true) : setAuthModalOpen(true))}
            >
              <span>{user ? 'CLAIM' : 'LOGIN'}</span>
            </button>
          </div>
        </div>

        <div className="hm-rain-banner">
          <div className="hm-rain-header">
            <h1 className="hm-rain-title">RAIN</h1>
            <p className="hm-rain-timer">
              <img src="/assets/icons/timer.svg" height={16} alt="" />
              <span>{formatCountdown(rainLeft)}</span>
            </p>
          </div>

          <div className="hm-rain-amt-wrap">
            <div className="hm-rain-coinbox">
              <img src="/assets/icons/coin.png" height={22} alt="" />
            </div>
            <div className="hm-rain-digits">
              {rainDigits.map((d, idx) => {
                const isTrailing = idx >= rainDigits.length - 3;
                return (
                  <React.Fragment key={idx}>
                    <span className={`hm-rain-digit ${isTrailing ? 'dimmed' : ''}`}>{d}</span>
                    {idx < rainDigits.length - 1 && <span className="hm-rain-sep" />}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          <h2 className="hm-rain-sub">TIP, WAGER &amp; PLAY TO INCREASE THE RAIN ON SITE!</h2>

          <img
            src="/assets/icons/coinreverse.png"
            className="hm-coinart first"
            height={48}
            width={48}
            alt=""
          />
          <img
            src="/assets/icons/coin.png"
            className="hm-coinart second"
            height={64}
            width={64}
            alt=""
          />
          <div className="hm-rain-swords" />
        </div>
      </div>

      {/* 2. ALL GAMES Smooth Sliding Pager */}
      <div className="hm-games-sec">
        <div className="hm-sec-header">
          <svg width="19" height="22" viewBox="0 0 19 22" fill="#FCA31E">
            <path d="M0 6.7481V10.7158L3.62116 12.8067V8.6235L0.013838 6.5412C0.00470492 6.60928 0 6.67839 0 6.7481Z" />
            <path d="M4.80713 13.4916L8.43192 15.5845V11.4006L4.80713 9.30817V13.4916Z" />
            <path d="M9.02488 6.18939L5.40063 8.28126L9.02488 10.3734L12.6491 8.28126L9.02488 6.18939Z" />
            <path d="M9.61792 15.5845L13.2427 13.4916V9.30817L9.61792 11.4006V15.5845Z" />
            <path d="M18.036 6.5412L14.4287 8.6235V12.8067L18.0499 10.7158V6.7481C18.0499 6.67839 18.0452 6.60928 18.036 6.5412Z" />
            <path d="M17.2701 5.39649C16.4397 4.91667 15.1589 4.17685 13.8357 3.41272L10.2114 5.50462L13.8356 7.59649L17.4443 5.5134C17.3893 5.47086 17.3312 5.43168 17.2701 5.39649Z" />
            <path d="M12.6493 2.72784C11.5729 2.1064 10.5499 1.51596 9.80559 1.0867C9.56485 0.947928 9.29485 0.87854 9.02485 0.87854C8.75481 0.87854 8.48477 0.947928 8.24391 1.08678C7.516 1.50742 6.49013 2.09968 5.40112 2.72828L9.02481 4.81987L12.6493 2.72784Z" />
            <path d="M4.21534 3.41302C2.91307 4.16474 1.64005 4.89962 0.780915 5.39608C0.719593 5.43143 0.661355 5.47073 0.606201 5.51343L4.21478 7.59648L7.83899 5.50461L4.21534 3.41302Z" />
            <path d="M0 15.3681C0 15.9246 0.298939 16.4424 0.780105 16.7198L0.780698 16.7202C1.50846 17.1407 2.53322 17.7323 3.62116 18.3603V14.1763L0 12.0854V15.3681Z" />
            <path d="M4.80713 19.045C6.11047 19.7973 7.38482 20.533 8.24464 21.0298C8.30536 21.0648 8.36795 21.0953 8.43192 21.1215V16.9542L4.80713 14.8611V19.045Z" />
            <path d="M9.61792 21.1214C9.68209 21.0952 9.74487 21.0646 9.80576 21.0295C10.6859 20.5219 11.9557 19.7889 13.2427 19.0458V14.8611L9.61792 16.9542V21.1214Z" />
            <path d="M14.4287 18.3609C15.5338 17.7227 16.5641 17.1276 17.2692 16.7201C17.751 16.4424 18.0499 15.9245 18.0499 15.3681V12.0853L14.4288 14.1762V18.3609H14.4287Z" />
          </svg>
          <p className="hm-sec-title">
            <span className="white">ALL</span> <span className="gold">GAMES</span>
          </p>
          <div className="hm-sec-line" />
          <button
            type="button"
            className="bevel-purple hm-arrow-btn"
            disabled={gamePage === 0}
            onClick={() => setGamePage((p) => Math.max(0, p - 1))}
            aria-label="Previous games"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M12 6L2 6M2 6L7.6 1M2 6L7.6 11" stroke="white" strokeWidth="2" />
            </svg>
          </button>
          <button
            type="button"
            className="bevel-purple hm-arrow-btn"
            disabled={gamePage >= maxPage}
            onClick={() => setGamePage((p) => Math.min(maxPage, p + 1))}
            aria-label="More games"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M0 6L10 6M10 6L4.4 11M10 6L4.4 1" stroke="white" strokeWidth="2" />
            </svg>
          </button>
        </div>

        <div className="hm-pager">
          <div
            className="hm-track"
            style={{ transform: `translateX(calc(${-gamePage} * (100% + 20px)))` }}
          >
            {pages.map((pageGames, pIdx) => (
              <div className="hm-games-grid" key={pIdx}>
                {pageGames.map((g) => (
                  <div className="hm-gamemode" key={g.key}>
                    <div className="hm-gamemode-info">
                      <img src={g.icon} height={16} alt="" />
                      <p>{g.title}</p>
                      <div className="hr-info-badge">
                        <svg width="7" height="9" viewBox="0 0 7 9" fill="none">
                          <path
                            d="M1.92754 6.14348V5.4C1.92754 5.2 1.9529 5.03043 2.00362 4.8913C2.05435 4.74348 2.14734 4.61304 2.28261 4.5C2.42633 4.38696 2.53623 4.3087 2.61232 4.26522C2.69686 4.21304 2.85326 4.13043 3.08152 4.01739L4.26087 3.43043C4.38768 3.36957 4.47645 3.32174 4.52717 3.28696C4.58635 3.24348 4.6413 3.17826 4.69203 3.0913C4.75121 3.00435 4.7808 2.89565 4.7808 2.76522V2.59565C4.7808 2.07391 4.34541 1.81304 3.47464 1.81304C2.62077 1.81304 2.19384 2.1 2.19384 2.67391V3.06522C2.19384 3.32609 2.07126 3.45652 1.82609 3.45652H0.355072C0.118358 3.45652 0 3.32609 0 3.06522V2.33478C0 1.66522 0.278986 1.1087 0.836957 0.665217C1.39493 0.221739 2.27415 0 3.47464 0C4.70048 0 5.59239 0.217391 6.15036 0.652174C6.71679 1.07826 7 1.62174 7 2.28261V2.71304C7 3.33913 6.86051 3.81739 6.58152 4.14783C6.31099 4.47826 5.93478 4.74348 5.4529 4.94348L4.76812 5.23043C4.52295 5.33478 4.36232 5.42609 4.28623 5.50435C4.21014 5.58261 4.1721 5.7087 4.1721 5.88261V6.14348C4.1721 6.28261 4.14674 6.38261 4.09601 6.44348C4.04529 6.49565 3.9523 6.52174 3.81703 6.52174H2.29529C2.16002 6.52174 2.0628 6.49565 2.00362 6.44348C1.9529 6.38261 1.92754 6.28261 1.92754 6.14348ZM4.1721 7.48696V8.62174C4.1721 8.76087 4.14674 8.86087 4.09601 8.92174C4.04529 8.97391 3.9523 9 3.81703 9H2.29529C2.16002 9 2.0628 8.97391 2.00362 8.92174C1.9529 8.86087 1.92754 8.76087 1.92754 8.62174V7.48696C1.92754 7.22609 2.05012 7.09565 2.29529 7.09565H3.81703C4.05374 7.09565 4.1721 7.22609 4.1721 7.48696Z"
                            fill="#423579"
                          />
                        </svg>
                        <div className="hr-info-desc">
                          <p>
                            TYPE: <span className="white">{g.type}</span>
                          </p>
                          <div className="hr-info-arrow" />
                        </div>
                      </div>
                    </div>
                    <Link to={g.path} className="gamemode-link" aria-label={g.title} />
                    <div
                      className="hm-gamemode-img"
                      style={{ backgroundImage: `url(${g.img})` }}
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Minecraft-Only Deposit Methods Showcase (ZERO CRYPTO!) */}
      <div className="hm-methods-box">
        <div className="hm-methods-header">
          <p>
            <span className="gold">HUGOGAMBLING</span> OFFERS VARIOUS MINECRAFT DEPOSIT METHODS
          </p>
          <div className="hm-methods-bar" />
          <p className={`hm-method-picked-label ${pickedMethodObj ? 'active' : ''}`}>
            {pickedMethodObj ? pickedMethodObj.name : 'PICK ONE'}
          </p>
        </div>

        <div className="hm-methods-row">
          {mcDepositMethods.map((m) => (
            <button
              type="button"
              key={m.key}
              title={m.name}
              className={`hm-method-btn ${
                selectedMethod !== '' && selectedMethod !== m.key ? 'unactive' : ''
              } ${selectedMethod === m.key ? 'picked' : ''}`}
              onClick={() => setSelectedMethod((prev) => (prev === m.key ? '' : m.key))}
            >
              <img src={m.src} alt={m.name} draggable={false} />
              <span>{m.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="hm-deposit-cta">
        <button
          type="button"
          className="bevel-gold hm-deposit-btn"
          onClick={() =>
            navigate(selectedMethod ? `/deposit?method=${encodeURIComponent(selectedMethod)}` : '/deposit')
          }
        >
          DEPOSIT
        </button>
      </div>

      {/* 5. Live Bets Feed */}
      <LiveBetsTable />
    </div>
  );
};
