import React, { useEffect, useRef, useState } from 'react';
import { formatGems, formatCents, formatGemsInputDisplay, parseGemsInput } from '../utils/format';
import { HugoEmblem3D, BrandWordmark } from './HugoBrand';

export { HugoEmblem3D, BrandWordmark };

// 1. Exact 1:1 port of HugoGambling Sn (index_core_app.js:3977-4001) animated rolling number counter
interface CountUpProps {
  end: number;
  start?: number;
  duration?: number;
  steps?: number;
  gray?: boolean;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  className?: string;
}

export const CountUp: React.FC<CountUpProps> = ({
  end,
  start,
  duration = 500,
  steps = 20,
  gray = true,
  decimals,
  suffix = '',
  prefix = '',
  className,
}) => {
  const target = Number.isFinite(end) ? end : 0;
  const initial = typeof start === 'number' && Number.isFinite(start) ? start : target;
  const [displayed, setDisplayed] = useState(initial);
  const prevRef = useRef(initial);

  useEffect(() => {
    const startVal = prevRef.current;
    if (startVal === target) {
      setDisplayed(target);
      return;
    }
    const diff = target - startVal;
    const totalSteps = Math.max(1, steps);
    const stepMs = Math.max(10, Math.floor(duration / totalSteps));
    let step = 0;

    const id = window.setInterval(() => {
      step += 1;
      if (step >= totalSteps) {
        window.clearInterval(id);
        prevRef.current = target;
        setDisplayed(target);
      } else {
        const nextVal = startVal + (diff * step) / totalSteps;
        prevRef.current = nextVal;
        setDisplayed(nextVal);
      }
    }, stepMs);

    return () => {
      window.clearInterval(id);
      prevRef.current = target;
    };
  }, [target, duration, steps]);

  if (typeof decimals === 'number') {
    return (
      <span className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
        {prefix}
        {displayed.toFixed(decimals)}
        {suffix}
      </span>
    );
  }

  const cents = formatCents(displayed);
  return (
    <span className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {prefix}
      {formatGems(displayed)}
      {cents && <span className={gray ? 'gray' : undefined}>{cents}</span>}
      {suffix}
    </span>
  );
};

// 2. Exact 1:1 port of HugoGambling Toggle (toggle_2b3665fc.css + toggle_ui.js) — 19x19 green checkmark box
interface HugoToggleProps {
  active: boolean;
  onChange: () => void;
  className?: string;
  ariaLabel?: string;
}

export const HugoToggle: React.FC<HugoToggleProps> = ({ active, onChange, className, ariaLabel }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={active}
    aria-label={ariaLabel}
    className={`hr-toggle-box ${active ? 'active' : ''} ${className || ''}`}
    onClick={onChange}
  >
    {active && (
      <svg width="9" height="7" viewBox="0 0 9 7" fill="none" aria-hidden="true">
        <path
          d="M1 3.5L3.3 5.8L8 1"
          stroke="#59E878"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )}
  </button>
);

// 3. Exact 1:1 port of HugoGambling Switch (switch_6f688411.css + switch_ui.js) — 31x11 track + 17x17 dot
interface HugoSwitchProps {
  active: boolean;
  onChange: () => void;
  green?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export const HugoSwitch: React.FC<HugoSwitchProps> = ({
  active,
  onChange,
  green = false,
  disabled = false,
  className,
  ariaLabel,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={active}
    aria-label={ariaLabel}
    disabled={disabled}
    className={`hr-switch ${active ? 'active' : ''} ${green ? 'green-mode' : ''} ${className || ''}`}
    onClick={onChange}
  >
    <span className="hr-switch-dot" />
  </button>
);

// 4. Exact 1:1 port of HugoGambling ActiveGameLoader (activegame_5b47ed75.css + active_game_loader.js)
export const ActiveGameLoader: React.FC<{ className?: string }> = ({ className }) => (
  <div className={`hr-active-loader ${className || ''}`} title="Live">
    <span className="hr-active-spinner" />
  </div>
);

// 5. Exact 1:1 port of HugoGambling RoundCount (index_core_app.js dc)
interface RoundCountProps {
  current?: number;
  total: number;
  active?: boolean;
  wide?: boolean;
  className?: string;
}

export const RoundCount: React.FC<RoundCountProps> = ({
  current,
  total,
  active = false,
  wide = false,
  className,
}) => (
  <div className={`hr-round-count ${active ? 'active' : ''} ${wide ? 'wide' : ''} ${className || ''}`}>
    <span className="hr-round-inner">
      {wide ? (
        <>
          <span className="hr-round-dot" />
          <span className="hr-round-label">
            {current !== undefined ? `${current} / ${total}` : `${total}`}
          </span>
        </>
      ) : (
        <>
          <span className="hr-round-dot" />
          <span className="hr-round-num">{total}</span>
        </>
      )}
    </span>
  </div>
);

// 6. Exact 1:1 port of HugoGambling Pagination (pagination_200a95f1.css + pagination.js)
interface PaginationProps {
  page: number;
  totalPages: number;
  onChange: (nextPage: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({ page, totalPages, onChange }) => {
  const safeTotal = Math.max(1, totalPages);
  if (safeTotal <= 1) return null;
  return (
    <div className="hr-pagination">
      <button
        type="button"
        className="hr-page-btn"
        disabled={page <= 1}
        onClick={() => onChange(Math.max(1, page - 1))}
      >
        PREV
      </button>
      <div className="hr-page-info">
        PAGE <span className="white">{page}</span> / {safeTotal}
      </div>
      <button
        type="button"
        className="hr-page-btn"
        disabled={page >= safeTotal}
        onClick={() => onChange(Math.min(safeTotal, page + 1))}
      >
        NEXT
      </button>
    </div>
  );
};

// 7. Exact 1:1 port of HugoGambling ea/Li/Qo formatted Gems input supporting k/m/b/t shorthand + commas
interface GemsInputProps {
  value: string;
  onChange: (rawOrFormatted: string) => void;
  onNumericChange?: (num: number) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  autoFocus?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}

export const GemsInput: React.FC<GemsInputProps> = ({
  value,
  onChange,
  onNumericChange,
  placeholder = '0',
  disabled = false,
  className,
  style,
  autoFocus,
  onKeyDown,
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Allow digits, commas, single decimal, and optional k/m/b/t suffix
    const cleaned = raw.replace(/[^0-9.,kmbtKMBT]/g, '');
    if (/[kmbt]$/i.test(cleaned)) {
      onChange(cleaned);
      onNumericChange?.(parseGemsInput(cleaned));
      return;
    }
    const formatted = formatGemsInputDisplay(cleaned);
    onChange(formatted);
    onNumericChange?.(parseGemsInput(formatted));
  };

  const handleBlur = () => {
    if (!value.trim()) return;
    const parsed = parseGemsInput(value);
    if (parsed > 0) {
      const formatted = parsed.toLocaleString('en-US');
      onChange(formatted);
      onNumericChange?.(parsed);
    } else if (value.trim() === '0') {
      onChange('');
      onNumericChange?.(0);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={value}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      className={className}
      style={style}
      autoComplete="off"
    />
  );
};

// 8. Splash Loader featuring bespoke 3D spinning HugoGambling Emblem + Flagship Wordmark
export const SplashLoader: React.FC<{ inline?: boolean }> = ({ inline = false }) => (
  <div className={inline ? 'hr-inline-loader' : 'hr-splash-loader'}>
    {!inline && (
      <div className="hr-splash-brand">
        <HugoEmblem3D size={84} interactive={false} />
        <BrandWordmark size="splash" />
      </div>
    )}
    <div className="hr-wave-bars" aria-label="Loading">
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <span key={i} className="hr-wave-bar" style={{ animationDelay: `${i * 0.09}s` }} />
      ))}
    </div>
  </div>
);

// 9. Exact 1:1 port of HugoGambling RateCard (ratecard_6e7eecfb.css Comp 2)
interface RateCardProps {
  serverIcon: string;
  serverLabel: string;
  rateFormatted: string;
}

export const RateCard: React.FC<RateCardProps> = ({ serverIcon, serverLabel, rateFormatted }) => (
  <div className="hr-rate-card">
    <div className="hr-rate-side">
      <img src={serverIcon} height={46} alt={serverLabel} />
      <div className="hr-rate-text">
        <span className="hr-rate-val">{rateFormatted}</span>
        <span className="hr-rate-sub">{serverLabel} MONEY</span>
      </div>
    </div>
    <span className="hr-rate-eq">=</span>
    <div className="hr-rate-side">
      <img src="/assets/icons/coin.png" height={34} alt="Gems" />
      <div className="hr-rate-text">
        <span className="hr-rate-val gold">1,000,000</span>
        <span className="hr-rate-sub">GEMS</span>
      </div>
    </div>
  </div>
);
