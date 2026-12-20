import React, { useEffect, useState } from 'react';
import { mcAvatarUrl, xpToLevel, levelTier } from '../utils/format';

interface AvatarProps {
  username?: string | null;
  xp?: number;
  anon?: boolean;
  size?: number;
  borderTier?: string;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

const BORDER_COLORS: Record<string, string> = {
  '': '#8F8DA1',
  green: '#56B66B',
  blue: '#559EE4',
  pink: '#BF50D1',
  gem: 'linear-gradient(133.08deg,#04B79D 25.84%,#2F8C62 97.55%)',
  fire: 'linear-gradient(133.08deg,#FF9900 58.33%,#F9AC39 68.04%)',
  gold: 'rgb(249,172,57)',
  silver: 'rgb(193,193,193)',
  bronze: 'rgb(154,108,108)',
  purple: 'linear-gradient(rgba(89,74,203,1),rgba(103,89,209,1))',
  blueteam: '#3EC5FF',
  yellowteam: '#DFFF18',
  dark: '#312E5B',
};

const INNER_BG: Record<string, string> = {
  bronze: 'rgb(65, 55, 83)',
  silver: 'rgb(96, 93, 126)',
  gold: '#674A44',
  dark: '#1D193A',
};

export const Avatar: React.FC<AvatarProps> = ({
  username,
  xp = 0,
  anon = false,
  size = 30,
  borderTier,
  onClick,
  className,
  style,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [username, anon]);

  const isEmpty = username === '?';
  const isAnon = Boolean(anon) || !username || username === 'Anonymous';
  const tier = borderTier ?? (isEmpty ? 'dark' : levelTier(xpToLevel(xp)));
  const bg = BORDER_COLORS[tier] || BORDER_COLORS[''];
  const innerFill = INNER_BG[tier] || 'var(--background)';

  return (
    <div
      className={className}
      onClick={onClick}
      style={{
        width: size,
        height: size,
        minWidth: size,
        borderRadius: 3,
        padding: 1,
        background: bg,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: onClick ? 'pointer' : undefined,
        flexShrink: 0,
        ...style,
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          borderRadius: 2,
          background: innerFill,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {isEmpty ? (
          <svg width="10" height="14" viewBox="0 0 10 14" fill="none" aria-hidden="true">
            <path
              d="M4.01 9.48V9.25C4.01 8.15 4.46 7.45 5.45 6.84C6.34 6.29 6.77 5.83 6.77 5.05C6.77 4.13 6.08 3.55 4.96 3.55C3.83 3.55 3.12 4.16 2.96 5.14L0.43 4.86C0.69 2.55 2.41 1.25 5.05 1.25C7.79 1.25 9.57 2.66 9.57 4.89C9.57 6.32 8.9 7.2 7.57 7.98C6.7 8.49 6.45 8.88 6.45 9.48H4.01ZM3.77 12.75V10.48H6.66V12.75H3.77Z"
              fill="#9296D6"
            />
          </svg>
        ) : isAnon || failed ? (
          <img
            src="/assets/icons/anon.svg"
            alt={username || 'Anonymous'}
            height={Math.min(16, Math.max(10, Math.round(size * 0.5)))}
            style={{ display: 'block' }}
          />
        ) : (
          <img
            src={mcAvatarUrl(username, Math.max(32, size * 2))}
            alt={username}
            width={size - 2}
            height={size - 2}
            onError={() => setFailed(true)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        )}
      </div>
    </div>
  );
};
