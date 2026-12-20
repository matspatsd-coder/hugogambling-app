import React from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems } from '../utils/format';
import { HugoEmblem3D, BrandWordmark } from './HugoBrand';
import './Footer.css';

export const Footer: React.FC = () => {
  const { setSupportOpen, minecraftServers } = useApp();
  const primarySrv = minecraftServers[0];

  return (
    <footer className="ft-container footer-container">
      <div className="ft-links-section">
        <div className="ft-logo">
          <HugoEmblem3D size={74} />
          <BrandWordmark size="footer" showTagline={false} />
        </div>

        <div className="ft-links">
          <div className="ft-col">
            <p>ABOUT US</p>
            <Link to="/docs/provably" className="footer-link">Provably Fair</Link>
            <Link to="/docs/privacy" className="footer-link">Privacy Policy</Link>
            <Link to="/docs/tos" className="footer-link">Terms of Service</Link>
            <Link to="/docs/faq" className="footer-link">Frequently Asked</Link>
          </div>

          <div className="ft-col">
            <p>COMMUNITY</p>
            <a href="https://discord.gg/hugogambling" target="_blank" rel="noreferrer" className="footer-link">
              Discord
            </a>
            <Link to="/leaderboard" className="footer-link">The Clash</Link>
            <Link to="/affiliates" className="footer-link">Affiliates</Link>
          </div>

          <div className="ft-col">
            <p>SUPPORT</p>
            <button className="footer-link" onClick={() => setSupportOpen(true)}>
              Live Chat
            </button>
            <Link to="/deposit" className="footer-link">Minecraft Deposits</Link>
            <Link to="/withdraw" className="footer-link">Minecraft Withdrawals</Link>
          </div>

          <div className="ft-col">
            <p>SERVER</p>
            <Link to="/deposit?method=hugosmp" className="footer-link" title="HugoSMP Official Minecraft Server">
              <img src="/assets/icons/hugosmp.png" height={20} alt="HugoSMP" style={{ objectFit: 'contain' }} />
              <span>HugoSMP</span>
            </Link>
          </div>
        </div>
      </div>

      {/* 100% Crypto-Free & Real-Money-Free Disclaimer + Minecraft Server Rate */}
      <div className="ft-disclaimer">
        <p style={{ flex: 1 }}>
          HugoGambling is an independent Minecraft server gaming &amp; rewards platform. All balances use virtual
          in-game Gems earned and exchanged exclusively via HugoSMP Minecraft server economy currency (HUGOSMP).
          No cryptocurrency or real-money deposits/withdrawals are used or supported on this site. Not affiliated with
          Mojang AB or Microsoft.
        </p>
        <div className="ft-divider" />
        <div className="ft-rate">
          <div className="ft-rate-swords" />
          <img className="ft-rate-coin" src="/assets/icons/fancycoin.png" height={60} alt="" />
          <span style={{ position: 'relative', zIndex: 1 }}>
            1,000,000 GEMS ={' '}
            <span className="gold">
              {formatGems(primarySrv?.moneyPerMillionGems || 1_000_000)} {primarySrv?.name || 'HUGOSMP'} $
            </span>
          </span>
        </div>
      </div>
    </footer>
  );
};
