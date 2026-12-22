import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents } from '../utils/format';
import { playSound } from '../utils/sound';
import './Cases.css';
import './Battles.css';

export const CreateBattlePage: React.FC = () => {
  const navigate = useNavigate();
  const { user, apiFetch, toast, setBalanceLocal, setAuthModalOpen } = useApp();

  const [cases, setCases] = useState<any[]>([]);
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [sortDesc, setSortDesc] = useState(true);

  const [playersMode, setPlayersMode] = useState<'1v1' | '1v1v1' | '1v1v1v1' | '2v2'>('1v1');
  const [gamemode, setGamemode] = useState<'standard' | 'crazy' | 'group'>('standard');
  const [isPrivate, setIsPrivate] = useState(false);
  const [minLevel, setMinLevel] = useState(0);
  const [funding, setFunding] = useState(0);
  const [borrow, setBorrow] = useState(0);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    apiFetch('/api/cases')
      .then((d) => setCases(d.cases || []))
      .catch(() => {});
  }, [apiFetch]);

  const caseMap = useMemo(() => new Map(cases.map((c) => [c.slug, c])), [cases]);

  const groupedSelected = useMemo(() => {
    const counts = new Map<string, number>();
    const order: string[] = [];
    for (const slug of selectedSlugs) {
      if (!counts.has(slug)) order.push(slug);
      counts.set(slug, (counts.get(slug) || 0) + 1);
    }
    return order
      .map((slug) => ({ c: caseMap.get(slug), count: counts.get(slug) || 0 }))
      .filter((x) => x.c);
  }, [selectedSlugs, caseMap]);

  const baseTotal = useMemo(
    () => selectedSlugs.reduce((sum, slug) => sum + (caseMap.get(slug)?.price || 0), 0),
    [selectedSlugs, caseMap]
  );

  const totalSeats = playersMode === '2v2' || playersMode === '1v1v1v1' ? 4 : playersMode === '1v1v1' ? 3 : 2;
  const othersPay = Math.floor(baseTotal * (1 - funding / 100));
  const youPay = Math.floor(baseTotal * (1 - borrow / 100)) + Math.floor(baseTotal * (funding / 100) * (totalSeats - 1));

  function addCase(slug: string, delta: 1 | -1) {
    if (delta > 0) {
      if (selectedSlugs.length >= 50) return toast('Maximum 50 cases per battle.', 'error');
      setSelectedSlugs((prev) => [...prev, slug]);
      playSound('click', 0.35);
    } else {
      setSelectedSlugs((prev) => {
        const idx = prev.lastIndexOf(slug);
        if (idx < 0) return prev;
        return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
      });
      playSound('click', 0.25);
    }
  }

  function selectPlayers(m: '1v1' | '1v1v1' | '1v1v1v1' | '2v2') {
    if (m === '2v2' && gamemode === 'group') setGamemode('standard');
    setPlayersMode(m);
    playSound('click', 0.3);
  }

  function selectGamemode(gm: 'standard' | 'crazy' | 'group') {
    if (gm === 'group' && playersMode === '2v2') return;
    setGamemode(gm);
    playSound('click', 0.3);
  }

  async function handleCreate() {
    if (!user) return setAuthModalOpen(true);
    if (!selectedSlugs.length) return toast('Add at least 1 case to create a battle.', 'error');
    setCreating(true);
    try {
      const teams = playersMode === '2v2' ? 2 : playersMode === '1v1v1v1' ? 4 : playersMode === '1v1v1' ? 3 : 2;
      const playersPerTeam = playersMode === '2v2' ? 2 : 1;
      const d = await apiFetch('/api/battles/create', {
        method: 'POST',
        body: JSON.stringify({
          mode: playersMode,
          teams,
          playersPerTeam,
          gamemode,
          crazy: gamemode === 'crazy',
          funding,
          borrow,
          minLvl: minLevel,
          isPrivate,
          caseSlugs: selectedSlugs,
        }),
      });
      setBalanceLocal(d.balance);
      playSound('deposit', 0.6);
      navigate(d.privKey ? `/battle/${d.battle.id}?pk=${d.privKey}` : `/battle/${d.battle.id}`);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setCreating(false);
    }
  }

  const filteredModalCases = useMemo(() => {
    return [...cases]
      .filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => (sortDesc ? b.price - a.price : a.price - b.price));
  }, [cases, search, sortDesc]);

  return (
    <div className="cb-page">
      {/* Header */}
      <div className="cb-header">
        <div className="cb-header-sec">
          <Link to="/battles" className="bevel-light co-back-btn">
            <svg xmlns="http://www.w3.org/2000/svg" width="5" height="8" viewBox="0 0 5 8" fill="none">
              <path
                d="M0.4976 4.00267C0.4976 3.87722 0.545618 3.75178 0.641454 3.65613L3.65872 0.646285C3.85066 0.454819 4.16185 0.454819 4.35371 0.646285C4.54556 0.837673 4.4976 1.00269 4.4976 1.33952L4.4976 4.00267L4.4976 6.50269C4.4976 7.00269 4.54547 7.16764 4.35361 7.35902C4.16175 7.55057 3.85056 7.55057 3.65863 7.35902L0.641361 4.34921C0.545509 4.25352 0.4976 4.12808 0.4976 4.00267Z"
                fill="#ADA3EF"
              />
            </svg>
            <span>BACK</span>
          </Link>
          <p className="cf-title">
            <img src="/assets/icons/battles.svg" height={18} alt="" />
            BATTLE CREATION
          </p>
        </div>

        <div className="cb-header-sec">
          <div className="cb-num-cases">
            <img src="/assets/icons/cases_explosion.svg" height={15} alt="" />
            <strong>{selectedSlugs.length}</strong>
            <span>/ 50 CASES</span>
          </div>

          <div className="cost" style={{ height: 32, padding: '0 12px', fontSize: 14 }}>
            <img src="/assets/icons/coin.png" height={15} alt="" />
            <span>
              {formatGems(youPay)}
              <span className="gray">{formatCents(youPay)}</span>
            </span>
          </div>

          <button
            type="button"
            className="bevel-gold"
            disabled={creating || !selectedSlugs.length}
            style={{ height: 34, padding: '0 18px', fontSize: 13 }}
            onClick={handleCreate}
          >
            {creating ? 'CREATING...' : 'CREATE BATTLE'}
          </button>
        </div>
      </div>

      <div style={{ height: 1, background: '#5a5499' }} />

      {/* Selected Cases Grid */}
      <div className="cb-cases-grid">
        <button type="button" className="cb-add-case" onClick={() => setModalOpen(true)}>
          <div className="cb-plus-box">+</div>
          <span>ADD CASE</span>
        </button>

        {groupedSelected.map(({ c, count }) => (
          <div key={c.slug} className="cs-card" style={{ paddingBottom: 12 }}>
            <div className="cs-card-bg" />
            <div className="cs-title-pill">{c.name}</div>
            <div className="cs-price-badge" style={{ margin: '8px 0 4px' }}>
              <img src="/assets/icons/coin.png" height={12} alt="" />
              <span>{formatGems(c.price)}</span>
            </div>
            <img src={c.img} alt={c.name} style={{ height: 86, width: 86, objectFit: 'contain', position: 'relative', zIndex: 1 }} />
            <div className="cb-card-controls">
              <button type="button" className="bevel-light cb-adder-btn" onClick={() => addCase(c.slug, -1)}>
                -
              </button>
              <span>{count}</span>
              <button type="button" className="bevel-light cb-adder-btn" onClick={() => addCase(c.slug, 1)}>
                +
              </button>
            </div>
          </div>
        ))}
      </div>

      <div style={{ height: 1, background: '#5a5499' }} />

      {/* 5 Exact Settings Sections */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="cb-settings-row">
          <div className="cb-settings-title">
            <img src="/assets/icons/user.svg" height={15} alt="" />
            <span>PLAYERS</span>
          </div>
          {(['1v1', '1v1v1', '1v1v1v1', '2v2'] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={m === '2v2' && gamemode === 'group'}
              className={`cb-setting-tab ${playersMode === m ? 'active' : ''}`}
              onClick={() => selectPlayers(m)}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="cb-settings-row">
          <div className="cb-settings-title">
            <img src="/assets/icons/cube.svg" height={17} alt="" />
            <span>GAMEMODE</span>
          </div>
          {[
            { id: 'standard', label: 'STANDARD' },
            { id: 'crazy', label: 'CRAZY MODE' },
            { id: 'group', label: 'GROUP MODE' },
          ].map((gm) => (
            <button
              key={gm.id}
              type="button"
              disabled={gm.id === 'group' && playersMode === '2v2'}
              className={`cb-setting-tab ${gamemode === gm.id ? 'active' : ''}`}
              onClick={() => selectGamemode(gm.id as any)}
            >
              {gm.label}
            </button>
          ))}
        </div>

        <div className="cb-settings-row">
          <div className="cb-settings-title">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 2L4 5.5V11.2C4 16.55 7.41 21.48 12 22.8C16.59 21.48 20 16.55 20 11.2V5.5L12 2Z"
                fill="#ADA3EF"
                fillOpacity="0.22"
                stroke="#ADA3EF"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M9.2 12.1L11.2 14.1L15.2 9.8" stroke="#FCA31E" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>PRIVACY</span>
          </div>
          <button type="button" className={`cb-setting-tab ${!isPrivate ? 'active' : ''}`} onClick={() => setIsPrivate(false)}>
            PUBLIC
          </button>
          <button type="button" className={`cb-setting-tab ${isPrivate ? 'active' : ''}`} onClick={() => setIsPrivate(true)}>
            PRIVATE
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
            <span>MIN LVL</span>
            <input
              type="number"
              min={0}
              max={100}
              value={minLevel}
              onChange={(e) => setMinLevel(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
              style={{
                width: 48,
                height: 28,
                textAlign: 'center',
                background: '#1f1a3c',
                border: '1px solid #4b4584',
                borderRadius: 4,
                color: '#fff',
                fontFamily: 'Geogrotesque Wide, sans-serif',
                fontWeight: 700,
              }}
            />
          </div>
        </div>

        <div className="cb-settings-row">
          <div className="cb-settings-title">
            <img src="/assets/icons/coin.png" height={17} alt="" />
            <span>FUNDING</span>
          </div>
          <input
            className="cb-range"
            type="range"
            min={0}
            max={100}
            value={funding}
            onChange={(e) => setFunding(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, #FCA31E 0%, #FCA31E ${funding}%, #2B284E ${funding}%, #2B284E 100%)`,
            }}
          />
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            YOU PAY <img src="/assets/icons/coin.png" height={14} alt="" /> <strong className="white">{formatGems(youPay)}</strong>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            OTHERS PAY <img src="/assets/icons/coin.png" height={14} alt="" /> <strong className="white">{formatGems(othersPay)}</strong>
          </span>
          <span className="gold bold" style={{ minWidth: 38, textAlign: 'right' }}>
            {funding}%
          </span>
        </div>

        <div className="cb-settings-row">
          <div className="cb-settings-title">
            <img src="/assets/icons/coin.png" height={17} alt="" />
            <span>BORROW (REDUCES COST &amp; WIN SHARE)</span>
          </div>
          <input
            className="cb-range"
            type="range"
            min={0}
            max={90}
            value={borrow}
            onChange={(e) => setBorrow(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, #866FEA 0%, #866FEA ${(borrow / 90) * 100}%, #2B284E ${(borrow / 90) * 100}%, #2B284E 100%)`,
            }}
          />
          <span className="white bold" style={{ minWidth: 38, textAlign: 'right' }}>
            {borrow}%
          </span>
        </div>
      </div>

      {/* 1:1 Case Selection Modal (Portaled to document.body) */}
      {modalOpen &&
        createPortal(
          <div className="cf-modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="cb-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="cb-modal-head">
              <button type="button" className="cf-exit-btn bevel-light" onClick={() => setModalOpen(false)}>
                ✕
              </button>
              <p className="cf-create-title" style={{ marginRight: 'auto' }}>
                <img src="/assets/icons/battles.svg" height={18} alt="" />
                CASE SELECTION
              </p>

              <button
                type="button"
                className={`cs-sort-btn ${sortDesc ? '' : 'asc'}`}
                onClick={() => setSortDesc((v) => !v)}
              >
                <span>
                  SORT BY: <span className="gold">{sortDesc ? 'HIGHEST' : 'LOWEST'}</span>
                </span>
              </button>

              <div className="cs-search-wrap">
                <input
                  className="cs-num-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="SEARCH FOR CASES"
                />
                <button type="button" className="cs-search-btn" aria-label="Search">
                  <img src="/assets/icons/search.svg" height={13} alt="" />
                </button>
              </div>
            </div>

            <div className="cb-modal-grid">
              {filteredModalCases.map((c) => {
                const count = selectedSlugs.filter((s) => s === c.slug).length;
                return (
                  <div
                    key={c.slug}
                    className="cs-card"
                    style={{
                      height: 224,
                      borderColor: count > 0 ? '#FCA31E' : undefined,
                      boxShadow: count > 0 ? '0 0 16px rgba(252,163,30,0.2)' : undefined,
                    }}
                  >
                    <div className="cs-card-bg" />
                    <div className="cs-title-pill">{c.name}</div>
                    <div className="cs-price-badge" style={{ margin: '8px 0 4px' }}>
                      <img src="/assets/icons/coin.png" height={12} alt="" />
                      <span>{formatGems(c.price)}</span>
                    </div>
                    <img src={c.img} alt={c.name} style={{ height: 82, width: 82, objectFit: 'contain', position: 'relative', zIndex: 1 }} />
                    <div className="cb-card-controls">
                      <button
                        type="button"
                        className="bevel-light cb-adder-btn"
                        disabled={count === 0}
                        onClick={() => addCase(c.slug, -1)}
                      >
                        -
                      </button>
                      <span>{count}</span>
                      <button type="button" className="bevel-gold cb-adder-btn" onClick={() => addCase(c.slug, 1)}>
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="cb-modal-foot">
              <div className="cf-footer-info" style={{ marginLeft: 0, marginRight: 'auto' }}>
                SELECTED <strong className="white">{selectedSlugs.length}</strong> / 50
              </div>
              <div className="cf-footer-info" style={{ marginLeft: 0 }}>
                CASE TOTAL
              </div>
              <div className="cost" style={{ height: 30, padding: '0 12px' }}>
                <img src="/assets/icons/coin.png" height={15} alt="" />
                <span>{formatGems(baseTotal)}</span>
              </div>
              <div className="cf-footer-bar" />
              <button type="button" className="bevel-gold cf-done-btn" onClick={() => setModalOpen(false)}>
                DONE
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
};
