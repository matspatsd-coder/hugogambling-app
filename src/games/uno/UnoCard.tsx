import React from 'react';
import './uno.css';

export const UNO_COLORS: Record<string, string> = {
  red: '#e5393b',
  yellow: '#f5b81c',
  green: '#2fa84f',
  blue: '#2b7de0',
  wild: '#231d47',
};

const DARK: Record<string, string> = {
  red: '#9d1c1f',
  yellow: '#b07c05',
  green: '#1b6e33',
  blue: '#184f97',
  wild: '#110d26',
};

export interface UnoCardObj {
  id: number;
  color: string;
  value: string;
}

export const Pinwheel: React.FC<{ size?: number }> = ({ size = 34 }) => (
  <svg viewBox="-20 -20 40 40" width={size} height={size} aria-hidden="true">
    <g transform="rotate(-22)">
      <path d="M0 0 L0 -17 A17 17 0 0 1 17 0 Z" fill={UNO_COLORS.red} />
      <path d="M0 0 L17 0 A17 17 0 0 1 0 17 Z" fill={UNO_COLORS.blue} />
      <path d="M0 0 L0 17 A17 17 0 0 1 -17 0 Z" fill={UNO_COLORS.yellow} />
      <path d="M0 0 L-17 0 A17 17 0 0 1 0 -17 Z" fill={UNO_COLORS.green} />
    </g>
    <circle r="17.5" fill="none" stroke="#fff" strokeWidth="2.5" />
  </svg>
);

const SkipGlyph: React.FC<{ c?: string; s?: number }> = ({ c = '#fff', s = 26 }) => (
  <svg viewBox="-12 -12 24 24" width={s} height={s} aria-hidden="true">
    <circle r="9" fill="none" stroke={c} strokeWidth="3.4" />
    <path d="M-6 6 L6 -6" stroke={c} strokeWidth="3.4" strokeLinecap="round" />
  </svg>
);

const ReverseGlyph: React.FC<{ c?: string; s?: number }> = ({ c = '#fff', s = 26 }) => (
  <svg
    viewBox="-12 -12 24 24"
    width={s}
    height={s}
    aria-hidden="true"
    fill="none"
    stroke={c}
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M-8 -3 H6 M2 -7 L6 -3 L2 1" />
    <path d="M8 4 H-6 M-2 0 L-6 4 L-2 8" />
  </svg>
);

const label = (v: string) =>
  v === 'draw2' ? '+2' : v === 'wild4' ? '+4' : v === 'wild' || v === 'skip' || v === 'reverse' ? '' : v;

const Glyph: React.FC<{ value: string; color: string; big?: boolean }> = ({ value, color, big }) => {
  const s = big ? 30 : 13;
  if (value === 'skip') return <SkipGlyph c={color} s={s} />;
  if (value === 'reverse') return <ReverseGlyph c={color} s={s} />;
  if (value === 'wild') return big ? <Pinwheel size={40} /> : <Pinwheel size={14} />;
  if (value === 'wild4') {
    return big ? (
      <span style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Pinwheel size={40} />
        <span className="uno-card__plus" style={{ position: 'absolute' }}>+4</span>
      </span>
    ) : (
      <span>+4</span>
    );
  }
  return <span>{label(value)}</span>;
};

export const UnoCard: React.FC<{
  card?: UnoCardObj | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  playable?: boolean;
  dim?: boolean;
  style?: React.CSSProperties;
}> = ({ card, size = 'md', className = '', playable = false, dim = false, style }) => {
  const color = card?.color || 'wild';
  const v = card?.value ?? '?';
  const base = UNO_COLORS[color] || UNO_COLORS.wild;
  return (
    <div
      className={`uno-card uno-card--${size} ${playable ? 'uno-card--playable' : ''} ${dim ? 'uno-card--dim' : ''} ${className}`}
      style={{ '--uc': base, '--ud': DARK[color] || DARK.wild, ...style } as React.CSSProperties}
      data-card={card?.id}
    >
      <div className="uno-card__in">
        <span className="uno-card__corner uno-card__corner--tl">
          <Glyph value={v} color="#fff" />
        </span>
        <span className="uno-card__corner uno-card__corner--br">
          <Glyph value={v} color="#fff" />
        </span>
        <div className="uno-card__badge">
          <div className="uno-card__badge-in">
            <Glyph value={v} color={color === 'wild' ? '#16112c' : base} big />
          </div>
        </div>
      </div>
    </div>
  );
};

export const UnoBack: React.FC<{
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  style?: React.CSSProperties;
}> = ({ size = 'md', className = '', style }) => (
  <div className={`uno-card uno-card--${size} uno-card--back ${className}`} style={style}>
    <div className="uno-card__in">
      <span className="uno-card__gem" />
    </div>
  </div>
);

export default UnoCard;
