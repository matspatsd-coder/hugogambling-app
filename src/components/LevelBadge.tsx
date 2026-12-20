import React from 'react';
import { xpToLevel, levelTier } from '../utils/format';

export const LevelBadge: React.FC<{ xp?: number; level?: number }> = ({ xp, level }) => {
  const lv = level ?? xpToLevel(xp ?? 0);
  const tier = levelTier(lv);

  const containerStyleMap: Record<string, React.CSSProperties> = {
    '': { background: '#8F8DA1', color: '#fff' },
    green: { background: '#56B66B', color: '#fff' },
    blue: { background: '#559EE4', color: '#D9D9D9' },
    pink: { background: '#BF50D1', color: '#D9D9D9' },
    gem: {
      border: '1px solid #04B79D',
      background: 'linear-gradient(90deg,rgba(156,255,172,0.25) 0%,rgba(0,181,156,0.25) 100%)',
    },
    fire: {
      border: '1px solid #FF9900',
      background: 'linear-gradient(53.13deg,rgba(255,153,0,0.25) 54.58%,rgba(249,172,57,0.25) 69.11%)',
    },
  };

  const textStyle: React.CSSProperties =
    tier === 'gem'
      ? {
          marginTop: -1,
          background: 'linear-gradient(90deg,#9CFFAC 0%,#00B59C 100%)',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          backgroundClip: 'text',
        }
      : tier === 'fire'
        ? {
            marginTop: -1,
            background: 'linear-gradient(53.13deg,#FF9900 54.58%,#F9AC39 69.11%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            backgroundClip: 'text',
            fontWeight: 700,
          }
        : { marginTop: -1 };

  return (
    <span
      className={`hr-level ${tier}`}
      style={{
        fontFamily: '"Geogrotesque Wide", sans-serif',
        fontWeight: 700,
        fontSize: 10,
        padding: '0 5px',
        height: 18,
        borderRadius: 3,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        flexShrink: 0,
        ...containerStyleMap[tier],
      }}
    >
      {tier === 'gem' && <img src="/assets/icons/greengem.png" height={10} alt="" />}
      {tier === 'fire' && <img src="/assets/icons/goldfire.png" height={10} alt="" />}
      <span style={textStyle}>{lv}</span>
    </span>
  );
};
