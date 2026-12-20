import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { rarityTier } from '../utils/format';
import { Avatar } from '../components/Avatar';
import './Cases.css';

export function formatCasePrice(n?: number | null): string {
  const num = Number(n || 0);
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export const CaseDot: React.FC<{ type?: 'green' | 'gold' }> = ({ type = 'green' }) => (
  <div className={`hr-dot ${type === 'gold' ? 'dot-gold' : 'green'}`} />
);

export const CaseTitle: React.FC<{ name?: string; full?: boolean }> = ({ name, full }) => (
  <div className={`hr-case-title ${full ? 'full' : ''}`}>
    <p>{name || ''}</p>
  </div>
);

export const CaseButton: React.FC<{ c: any }> = ({ c }) => (
  <div className="hr-case-button">
    <CaseTitle name={c?.name} />
    <div className="hr-case-button-cost">
      <img src="/assets/icons/coin.png" height={13} alt="" loading="lazy" />
      <p>{formatCasePrice(c?.price)}</p>
    </div>
    <img className="hr-case-button-image" src={c?.img} height={120} alt={c?.name || ''} loading="lazy" />
    <Link to={`/cases/${c?.slug}`} className="gamemode-link" aria-label={c?.name || 'Open case'} />
    <div className="hr-case-button-bg" />
  </div>
);

export const LiveDropsBar: React.FC = () => {
  const { apiFetch, subscribeWs, subscribeSocket, socket } = useApp();
  const [tab, setTab] = useState<'live' | 'top'>('live');
  const [open, setOpen] = useState(true);
  const [liveDrops, setLiveDrops] = useState<any[]>([]);
  const [topDrops, setTopDrops] = useState<any[]>([]);

  useEffect(() => {
    apiFetch('/api/cases/drops')
      .then((d) => {
        setLiveDrops((d.live || []).slice(0, 20));
        setTopDrops((d.top || []).slice(0, 20));
      })
      .catch(() => {});
  }, [apiFetch]);

  useEffect(() => {
    if (socket?.connected) {
      socket.emit('cases:subscribe');
    }
    const unsubAll = subscribeSocket('cases:drops:all', (list: any[]) => {
      if (Array.isArray(list)) setLiveDrops(list.slice(0, 20));
    });
    const unsubTop = subscribeSocket('cases:drops:top', (list: any[]) => {
      if (Array.isArray(list)) setTopDrops(list.slice(0, 20));
    });
    const unsubNew = subscribeSocket('cases:drops', (incoming: any[]) => {
      if (!Array.isArray(incoming) || !incoming.length) return;
      setLiveDrops((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        const fresh = incoming.filter((x) => !ids.has(x.id));
        return [...fresh, ...prev].slice(0, 20);
      });
      const topFresh = incoming.filter((e) => e.top || Number(e.item?.price || 0) >= 50_000);
      if (topFresh.length) {
        setTopDrops((prev) =>
          [...topFresh, ...prev]
            .filter((v, idx, arr) => arr.findIndex((a) => a.id === v.id) === idx)
            .sort((a, b) => (b.item?.price || 0) - (a.item?.price || 0))
            .slice(0, 20)
        );
      }
    });
    const unsubWs = subscribeWs('cases:drop', (msg) => {
      const drop = msg?.drop || msg;
      if (drop?.id) {
        setLiveDrops((prev) => (prev.some((x) => x.id === drop.id) ? prev : [drop, ...prev].slice(0, 20)));
        if (drop.top || Number(drop.item?.price || 0) >= 50_000) {
          setTopDrops((prev) =>
            prev.some((x) => x.id === drop.id)
              ? prev
              : [drop, ...prev].sort((a, b) => (b.item?.price || 0) - (a.item?.price || 0)).slice(0, 20)
          );
        }
      }
    });
    return () => {
      unsubAll();
      unsubTop();
      unsubNew();
      unsubWs();
    };
  }, [socket, subscribeSocket, subscribeWs]);

  const list = tab === 'live' ? liveDrops : topDrops;

  return (
    <div className="hr-case-drops-container">
      <div className="hr-drops-header">
        <div className="hr-drops-options">
          <button
            type="button"
            className={`bevel-light hr-drops-option ${tab === 'live' ? 'active' : ''}`}
            onClick={() => setTab('live')}
          >
            <CaseDot type="green" />
            LIVE DROPS
          </button>
          <button
            type="button"
            className={`bevel-light hr-drops-option ${tab === 'top' ? 'active' : ''}`}
            onClick={() => setTab('top')}
          >
            <CaseDot type="gold" />
            TOP DROPS
          </button>
        </div>

        <div className="hr-drops-bar" />

        <svg
          className={`hr-drops-arrow ${open ? '' : 'active'}`}
          onClick={() => setOpen((o) => !o)}
          xmlns="http://www.w3.org/2000/svg"
          width="10"
          height="6"
          viewBox="0 0 10 6"
          fill="none"
        >
          <path
            d="M4.99998 6C4.82076 6 4.64157 5.92807 4.50493 5.78451L0.205142 1.26463C-0.0683806 0.977107 -0.0683806 0.510942 0.205142 0.223538C0.478554 -0.0638665 0.714286 0.00798196 1.19548 0.00798455H4.99998L8.57143 0.00798564C9.28572 0.00798564 9.52137 -0.0637267 9.79476 0.223677C10.0684 0.511081 10.0684 0.977246 9.79476 1.26477L5.49504 5.78465C5.35834 5.92823 5.17914 6 4.99998 6Z"
            fill="#9489DB"
          />
        </svg>
      </div>

      <div className={`hr-drops-container ${open ? 'active' : ''}`}>
        {list.map((d) => {
          const price = Number(d.item?.price || 0);
          const tier = rarityTier(price);
          const isTop = Boolean(tab === 'top' || d.top || price >= 50_000);
          const slug = d.case?.slug || d.caseSlug || 'farm-case';
          const caseImg = d.case?.img || d.caseImg;
          const username = d.user?.username || d.username || 'Anonymous';
          const xp = d.user?.xp ?? d.xp ?? 0;

          return (
            <div key={d.id} className={`hr-live-drop-container ${isTop ? 'drop-gold' : ''}`}>
              <div className="hr-live-drop-header">
                <div className="hr-live-drop-type">
                  <CaseDot type={isTop ? 'gold' : 'green'} />
                </div>
                <div className="hr-live-drop-avatar">
                  <Avatar username={username} xp={xp} size={25} />
                </div>
                <button type="button" className="hr-live-drop-view" aria-label="Open case">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="13"
                    height="8"
                    viewBox="0 0 13 8"
                    fill={isTop ? 'var(--gold)' : '#ADA3EF'}
                  >
                    <path d="M6.5 0C4.01621 0 1.76378 1.3589 0.101718 3.56612C-0.0339061 3.74696 -0.0339061 3.99959 0.101718 4.18042C1.76378 6.3903 4.01621 7.74921 6.5 7.74921C8.98379 7.74921 11.2362 6.3903 12.8983 4.18308C13.0339 4.00225 13.0339 3.74962 12.8983 3.56878C11.2362 1.3589 8.98379 0 6.5 0ZM6.67817 6.60305C5.02941 6.70676 3.66784 5.34786 3.77156 3.69643C3.85665 2.33487 4.96026 1.23126 6.32183 1.14616C7.97059 1.04245 9.33216 2.40135 9.22844 4.05278C9.14069 5.41168 8.03708 6.51529 6.67817 6.60305ZM6.59573 5.34254C5.70753 5.39838 4.97356 4.66708 5.03206 3.77887C5.07727 3.0449 5.67296 2.45188 6.40692 2.40401C7.29513 2.34816 8.0291 3.07947 7.97059 3.96768C7.92273 4.70431 7.32704 5.29733 6.59573 5.34254Z" />
                  </svg>
                  <Link to={`/cases/${slug}`} className="gamemode-link" aria-label={d.case?.name || d.caseName || slug} />
                </button>
              </div>

              <div className="hr-live-drop-details">
                <div className="hr-live-drop-case">
                  <img src={caseImg} height={40} alt="" />
                </div>
                <div className={`hr-live-item-container tier-${tier}`} title={d.item?.name}>
                  <img src={d.item?.img} height={40} alt={d.item?.name || ''} />
                </div>
              </div>

              <div className="cost hr-live-drop-cost">
                <img src="/assets/icons/coin.png" height={15} alt="" />
                {price.toLocaleString('en-US')}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const CasesShell: React.FC<{ opening?: boolean; children: React.ReactNode }> = ({ opening, children }) => (
  <div className={`hr-cases-base ${opening ? 'opening' : ''}`}>
    <div className="hr-drops-wrap">
      <LiveDropsBar />
    </div>
    {children}
  </div>
);

export const CasesPage: React.FC = () => {
  const { apiFetch } = useApp();
  const [cases, setCases] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'ALL' | 'FEATURED' | 'TRENDING'>('ALL');
  const [search, setSearch] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortOrder, setSortOrder] = useState<'DESCENDING' | 'ASCENDING'>('DESCENDING');

  useEffect(() => {
    apiFetch('/api/cases')
      .then((d) => {
        setCases(Array.isArray(d) ? d : d.cases || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [apiFetch]);

  const filtered = React.useMemo(() => {
    if (!Array.isArray(cases)) return [];
    const parsedMin = minPrice.trim() === '' ? NaN : Number(minPrice);
    const parsedMax = maxPrice.trim() === '' ? NaN : Number(maxPrice);
    const minVal = isNaN(parsedMin) ? 0 : Math.max(0, parsedMin);
    const maxVal = isNaN(parsedMax) ? Number.MAX_VALUE : parsedMax;

    let list: any[];
    if (tab === 'TRENDING') {
      list = cases
        .filter((n) => (n.opened7d || 0) > 0)
        .sort((a, b) => (b.opened7d || 0) - (a.opened7d || 0) || a.price - b.price)
        .slice(0, 12);
    } else {
      list = cases.filter((n) => tab !== 'FEATURED' || n.featured);
      list =
        sortOrder === 'DESCENDING'
          ? [...list].sort((a, b) => b.price - a.price)
          : [...list].sort((a, b) => a.price - b.price);
    }

    const q = search.toLowerCase();
    return list.filter(
      (n) => n.price >= minVal && n.price <= maxVal && String(n?.name || '').toLowerCase().includes(q)
    );
  }, [cases, tab, minPrice, maxPrice, search, sortOrder]);

  return (
    <CasesShell>
      <div className="hr-cases-container fadein">
        <div className="hr-cases-filters">
          <p className="hr-cases-heading">
            <img src="/assets/icons/cases_explosion.svg" height={20} alt="" />
            CASES
          </p>

          <div className="hr-cases-options">
            {(['ALL', 'FEATURED', 'TRENDING'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`hr-cases-option ${tab === t ? 'active' : ''}`}
                onClick={() => setTab(t)}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="hr-cases-inputs">
            <div className="hr-number-container small">
              <img src="/assets/icons/coin.png" height={13} alt="" />
              <input
                className="hr-number-input"
                type="number"
                placeholder="MIN PRICE..."
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
              />
            </div>

            <div className="hr-number-container small">
              <img src="/assets/icons/coin.png" height={13} alt="" />
              <input
                className="hr-number-input"
                type="number"
                placeholder="MAX PRICE..."
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />
            </div>

            <div className="hr-search-container">
              <input
                className="hr-number-input"
                type="text"
                placeholder="SEARCH FOR CASES"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button type="button" className="hr-search-button" aria-label="Search">
                <img src="/assets/icons/search.svg" alt="" />
              </button>
            </div>

            <button
              type="button"
              className={`hr-sort-by ${sortOrder === 'DESCENDING' ? 'flip' : ''} ${
                tab === 'TRENDING' ? 'no-sort' : ''
              }`}
              onClick={() => setSortOrder((prev) => (prev === 'DESCENDING' ? 'ASCENDING' : 'DESCENDING'))}
            >
              <p>
                SORT BY: <span className="gold">{sortOrder}</span>
              </p>
              <svg
                className="arrow"
                width="7"
                height="5"
                viewBox="0 0 7 5"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M3.50001 0.994671C3.62547 0.994671 3.7509 1.04269 3.84655 1.13852L6.8564 4.15579C7.04787 4.34773 7.04787 4.65892 6.8564 4.85078C6.66501 5.04263 6.5 4.99467 6.16316 4.99467L3.50001 4.99467L1 4.99467C0.5 4.99467 0.335042 5.04254 0.14367 4.85068C-0.0478893 4.65883 -0.0478893 4.34764 0.14367 4.1557L3.15347 1.13843C3.24916 1.04258 3.3746 0.994671 3.50001 0.994671Z"
                  fill="#9489DB"
                />
              </svg>
            </button>
          </div>
        </div>

        {!loading && (
          <div className="hr-cases-grid">
            {filtered.length === 0 ? (
              <p className="hr-cases-none">
                {tab === 'TRENDING' ? 'No trending cases right now.' : 'No cases match.'}
              </p>
            ) : (
              filtered.map((c) => <CaseButton key={c.slug || c.id} c={c} />)
            )}
          </div>
        )}
      </div>
    </CasesShell>
  );
};
