import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { raritySword, rarityTier } from '../utils/format';
import { HugoJackpotEmblem } from '../components/HugoBrand';
import {
  SUPER_R_DURATION_MS,
  SUPER_R_STILL_ITEM,
  buildSuperReel,
  generateCaseReel,
  injectSuperRTeasers,
  playSpinRare,
  playSpinTick,
  unlockAndPreloadAudio,
} from '../utils/sound';
import { CasesShell, CaseTitle, formatCasePrice } from './CasesPage';
import './Cases.css';

/* --- 1:1 Toggle Component (toggle-2b3665fc.js) --- */
const FastToggle: React.FC<{ active: boolean; toggle: () => void }> = ({ active, toggle }) => (
  <div
    className={`hr-toggle ${active ? 'active' : ''}`}
    onClick={(e) => {
      e.stopPropagation();
      toggle();
    }}
  >
    <svg width="9" height="7" viewBox="0 0 9 7" xmlns="http://www.w3.org/2000/svg">
      <path d="M3.44629 6.86513C3.36035 6.95167 3.24317 7 3.12139 7C2.99962 7 2.88244 6.95167 2.7965 6.86513L0.201966 4.26582C-0.0673219 3.99609 -0.0673219 3.5588 0.201966 3.28953L0.526857 2.9641C0.796145 2.69436 1.23224 2.69436 1.50153 2.9641L3.12139 4.58665L7.49847 0.202302C7.76776 -0.0674338 8.20431 -0.0674338 8.47314 0.202302L8.79803 0.527733C9.06732 0.797469 9.06732 1.23475 8.79803 1.50403L3.44629 6.86513Z" />
    </svg>
  </div>
);

/* --- 1:1 CaseItem Card (caseitem-a134ee36.js — 130x170 preview card) --- */
const CaseItemCard: React.FC<{ item: any; grid?: boolean }> = ({ item, grid }) => {
  const price = Number(item?.price || 0);
  const tier = rarityTier(price);
  const probText =
    typeof item?.probability === 'number'
      ? Number(item.probability.toFixed(3)).toString()
      : item?.probability || '0.000';

  return (
    <div className={`hr-case-item ${grid ? 'grid' : ''} tier-${tier}`}>
      <div className="hr-case-item-content">
        <p className="hr-case-item-name">{item?.name || 'Unknown Item'}</p>
        <p className="hr-case-item-percent">{probText}%</p>
        <img className="hr-case-item-img" src={item?.img} height={88} alt="" draggable={false} />
      </div>
      <div className="hr-case-item-price">
        <img src="/assets/icons/coin.png" height={12} alt="" />
        <p>{price.toLocaleString('en-US', { minimumFractionDigits: 0 })}</p>
      </div>
      <img className="hr-case-item-sword" src={raritySword(price)} height={70} alt="" />
    </div>
  );
};

/* --- 1:1 WinItem Card (casepage-0b4f3990.js Component 3/4 — 170x200 #2F2B49) --- */
const WinItemCard: React.FC<{ item: any }> = ({ item }) => {
  const price = Number(item?.price || 0);
  const tier = rarityTier(price);

  return (
    <div className={`hr-win-item tier-${tier}`}>
      <div className="hr-win-item-content">
        <img className="hr-win-item-img" src={item?.img} height={75} alt="" draggable={false} />
        <p className="hr-win-item-name">{item?.name || 'Unknown Item'}</p>
      </div>
      <div className="cost hr-win-item-cost">
        <img src="/assets/icons/coin.png" height={12} alt="" />
        <p>{price.toLocaleString('en-US')}</p>
      </div>
      <img className="hr-win-item-sword" src={raritySword(price)} height={70} alt="" />
    </div>
  );
};

/* --- 1:1 Zero-Lag Optical Spotlight CaseSpinner (synchronized 60fps DOMMatrix m41 spotlight + unified multi-jackpot clock!) --- */
const SPINNER_METRICS = {
  normal: { width: 130, gap: 50 },
  compact: { width: 90, gap: 24 },
};

type SpinChoreographyStage = 'idle' | 'stage1' | 'reveal' | 'stage2';

interface CaseSpinnerProps {
  stage1Reel: any[];
  stage2Reel: any[] | null;
  hasSuperWinner: boolean;
  spinStage: SpinChoreographyStage;
  spinSeq: number;
  spinTime: number;
  stage1Offset: number;
  stage2Offset: number;
  isStage1TickMaster: boolean;
  isStage2TickMaster: boolean;
  height: number | null;
  columns: number;
}

const CaseSpinner: React.FC<CaseSpinnerProps> = ({
  stage1Reel,
  stage2Reel,
  hasSuperWinner,
  spinStage,
  spinSeq,
  spinTime,
  stage1Offset,
  stage2Offset,
  isStage1TickMaster,
  isStage2TickMaster,
  height,
  columns,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Array<HTMLDivElement | null>>([]);
  const imgRefs = useRef<Array<HTMLElement | null>>([]);
  const backRefs = useRef<Array<HTMLImageElement | null>>([]);
  const rafRef = useRef<number>(0);

  const [compact, setCompact] = useState(
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 560px)').matches : false
  );

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      setCompact(entry.contentRect.width < 440);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isStage2Active = spinStage === 'stage2' && hasSuperWinner && Boolean(stage2Reel?.length);
  const isRevealActive = spinStage === 'reveal' && hasSuperWinner;
  const activeReel = isStage2Active && stage2Reel ? stage2Reel : stage1Reel || [];

  const metrics = compact ? SPINNER_METRICS.compact : SPINNER_METRICS.normal;
  const step = metrics.width + metrics.gap;
  const restTranslate = 4 * step + metrics.width / 2;

  const slotDims = React.useMemo(() => {
    if (height) {
      return {
        img: Math.round(height * 0.6),
        localImg: Math.round(height * 0.56),
        back: Math.round(height * 0.72),
      };
    }
    if (compact) {
      return { img: 68, localImg: 58, back: 76 };
    }
    return { img: 100, localImg: 84, back: 112 };
  }, [height, compact]);

  // Synchronized 60fps optical spotlight helper — reads EXACT live DOMMatrix m41 so center highlight has 0.0ms lag!
  const applyOpticalSpotlight = React.useCallback(
    (trackX: number, curWidth: number, curStep: number, count: number) => {
      const halfW = curWidth / 2;
      const radius = curStep * 0.86;
      for (let i = 0; i < count; i++) {
        const slotEl = slotRefs.current[i];
        const imgEl = imgRefs.current[i];
        const backEl = backRefs.current[i];
        if (!slotEl) continue;

        const slotCenterX = trackX + i * curStep + halfW;
        const dist = Math.abs(slotCenterX);
        const prox = Math.max(0, 1 - dist / radius);
        const smooth = prox * prox * (3 - 2 * prox);

        slotEl.style.opacity = (0.34 + 0.66 * smooth).toFixed(3);
        if (imgEl) {
          imgEl.style.transform = `scale(${(1 + 0.24 * smooth).toFixed(3)})`;
        }
        if (backEl) {
          backEl.style.opacity = (0.38 + 0.48 * smooth).toFixed(3);
        }
      }
    },
    []
  );

  // Idle resting spotlight (centers slot 4 immediately so box never looks flat or mismatched)
  useLayoutEffect(() => {
    if (spinStage !== 'idle') return;
    cancelAnimationFrame(rafRef.current);
    const rail = railRef.current;
    if (rail) {
      rail.getAnimations().forEach((a) => a.cancel());
      rail.style.transform = `translateX(-${restTranslate}px)`;
    }
    applyOpticalSpotlight(-restTranslate, metrics.width, step, activeReel.length);
  }, [spinStage, restTranslate, metrics.width, step, activeReel.length, applyOpticalSpotlight]);

  // Launch Stage-1 or Stage-2 synchronized WAAPI rail spin + 60fps pixel-locked optical spotlight + master tick audio
  useLayoutEffect(() => {
    const shouldSpin = spinStage === 'stage1' || isStage2Active;
    if (!shouldSpin || !activeReel.length) return;

    const rail = railRef.current;
    if (!rail) return;

    unlockAndPreloadAudio();
    cancelAnimationFrame(rafRef.current);

    const isCompactNow = (boxRef.current?.clientWidth || 900) < 440;
    const curMetrics = isCompactNow ? SPINNER_METRICS.compact : SPINNER_METRICS.normal;
    const curStep = curMetrics.width + curMetrics.gap;
    const half = curMetrics.width / 2;
    const startPx = 5 * curStep + half;
    const endPx = 50 * curStep + half;

    const rawOffset = isStage2Active ? stage2Offset : stage1Offset;
    const curOffset = Math.round((rawOffset * curMetrics.width) / SPINNER_METRICS.normal.width);
    const dur = spinTime || 7000;
    const shouldFireTicks = isStage2Active ? isStage2TickMaster : isStage1TickMaster;
    const count = activeReel.length;

    rail.getAnimations().forEach((a) => a.cancel());
    rail.animate(
      [
        { transform: `translateX(-${startPx}px)`, offset: 0, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateX(${-endPx - curOffset}px)`, offset: 0.9, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateX(${-endPx - curOffset}px)`, offset: 0.95, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateX(-${endPx}px)`, offset: 1, easing: 'cubic-bezier(.05,.85,.3,1)' },
      ],
      { duration: dur, fill: 'forwards' }
    );

    let lastCenterSlot: number | null = null;
    const endTime = performance.now() + dur + 120;

    const tickLoop = () => {
      const rEl = railRef.current;
      if (!rEl) return;
      const tr = getComputedStyle(rEl).transform;
      const mat = tr && tr !== 'none' ? new DOMMatrixReadOnly(tr) : null;
      const trackX = mat ? mat.m41 : -startPx;

      applyOpticalSpotlight(trackX, curMetrics.width, curStep, count);

      if (shouldFireTicks) {
        const centerSlot = Math.round((-half - trackX) / curStep);
        if (lastCenterSlot !== null && centerSlot !== lastCenterSlot) {
          playSpinTick();
        }
        lastCenterSlot = centerSlot;
      }

      if (performance.now() < endTime) {
        rafRef.current = requestAnimationFrame(tickLoop);
      } else {
        applyOpticalSpotlight(-endPx, curMetrics.width, curStep, count);
      }
    };

    applyOpticalSpotlight(-startPx, curMetrics.width, curStep, count);
    rafRef.current = requestAnimationFrame(tickLoop);

    return () => {
      cancelAnimationFrame(rafRef.current);
    };
  }, [
    spinStage,
    isStage2Active,
    spinSeq,
    spinTime,
    stage1Offset,
    stage2Offset,
    isStage1TickMaster,
    isStage2TickMaster,
    activeReel.length,
    applyOpticalSpotlight,
  ]);

  useEffect(() => {
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  const boxStyle: React.CSSProperties = {
    ...(height ? { height: `${height}px`, minHeight: `${height}px` } : {}),
    ...(columns > 1
      ? { flex: `0 0 calc((100% - ${(columns - 1) * 12}px) / ${columns})`, minWidth: 0 }
      : columns === 1
      ? { flex: '1 1 100%', minWidth: 0 }
      : {}),
  };

  const renderPhaseKey = `${spinSeq}-${isStage2Active ? 's2' : 's1'}`;
  slotRefs.current.length = activeReel.length;
  imgRefs.current.length = activeReel.length;
  backRefs.current.length = activeReel.length;

  return (
    <div
      ref={boxRef}
      className={`hr-case-spinner-box ${isRevealActive || isStage2Active ? 'super-gold' : ''}`}
      style={boxStyle}
    >
      <div
        ref={railRef}
        className="hr-spinner-items"
        style={{
          gap: `${metrics.gap}px`,
          transform: `translateX(-${restTranslate}px)`,
        }}
      >
        {activeReel.map((cell, idx) => {
          const isSuperSlot = cell?.id === 'super' || cell?.id === 'teaser' || Boolean(cell?.isSuperEmblem);
          const isLocal = Boolean(cell?.local);
          const price = Number(cell?.price || 0);
          const imgH = isLocal ? slotDims.localImg : slotDims.img;
          return (
            <div
              key={`${renderPhaseKey}-${idx}`}
              ref={(el) => {
                slotRefs.current[idx] = el;
              }}
              className={`hr-spinner-slot ${compact ? 'compact' : ''}`}
            >
              {isSuperSlot ? (
                <div
                  ref={(el) => {
                    imgRefs.current[idx] = el;
                  }}
                  className="hr-spinner-slot-img hr-jp-slot-wrap"
                >
                  <HugoJackpotEmblem
                    size={Math.round(imgH * 1.24)}
                    active={idx === 50 && cell?.id === 'super' && isRevealActive}
                  />
                </div>
              ) : (
                <img
                  ref={(el) => {
                    imgRefs.current[idx] = el;
                  }}
                  className="hr-spinner-slot-img"
                  src={cell?.img || raritySword(price)}
                  height={imgH}
                  alt=""
                  draggable={false}
                  onError={(e) => {
                    const target = e.currentTarget;
                    if (!target.dataset.fb) {
                      target.dataset.fb = '1';
                      target.src = raritySword(price);
                    }
                  }}
                />
              )}
              {!isLocal && !isSuperSlot && (
                <img
                  ref={(el) => {
                    backRefs.current[idx] = el;
                  }}
                  className="hr-spinner-slot-back"
                  src={raritySword(price)}
                  height={slotDims.back}
                  alt=""
                  draggable={false}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* --- 1:1 Single Case Open Page (ci in casepage-0b4f3990.js) --- */
export const CaseOpenPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const { user, apiFetch, setAuthModalOpen, setBalanceLocal, toast } = useApp();

  const [caseData, setCaseData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState<1 | 2 | 3 | 4>(1);
  const [reels, setReels] = useState<any[][]>([]);
  const [superReels, setSuperReels] = useState<Array<any[] | null>>([]);
  const [superFlags, setSuperFlags] = useState<boolean[]>([]);
  const [state, setState] = useState<'' | 'loading' | 'spinning' | 'win'>('');
  const [spinStage, setSpinStage] = useState<SpinChoreographyStage>('idle');
  const [spinSeq, setSpinSeq] = useState(0);
  const [offset, setOffset] = useState(0);
  const [superOffset, setSuperOffset] = useState(0);
  const [winnings, setWinnings] = useState<any[]>([]);
  const [spinTime, setSpinTime] = useState(7000);
  const [winTime, setWinTime] = useState(3000);
  const [contentsOpen, setContentsOpen] = useState(false);

  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 560px)').matches : false
  );
  const [isShortMobile, setIsShortMobile] = useState(
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 560px) and (max-height: 720px)').matches
      : false
  );

  const phaseTimersRef = useRef<number[]>([]);
  const clearPhaseTimers = () => {
    phaseTimersRef.current.forEach((t) => window.clearTimeout(t));
    phaseTimersRef.current = [];
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContentsOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const mq1 = window.matchMedia('(max-width: 560px)');
    const mq2 = window.matchMedia('(max-width: 560px) and (max-height: 720px)');
    const h1 = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    const h2 = (e: MediaQueryListEvent) => setIsShortMobile(e.matches);
    mq1.addEventListener('change', h1);
    mq2.addEventListener('change', h2);
    return () => {
      document.removeEventListener('keydown', onKey);
      mq1.removeEventListener('change', h1);
      mq2.removeEventListener('change', h2);
      clearPhaseTimers();
    };
  }, []);

  useEffect(() => {
    setLoading(true);
    clearPhaseTimers();
    setState('');
    setSpinStage('idle');
    setWinnings([]);
    setSuperReels([]);
    setSuperFlags([]);
    apiFetch(`/api/cases/${slug}`)
      .then((d) => {
        const c = d.case || d;
        setCaseData(c);
        if (c?.items?.length) {
          const initial: any[][] = [];
          for (let i = 0; i < 4; i++) {
            initial[i] = generateCaseReel(c.items);
          }
          setReels(initial);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [slug, apiFetch]);

  const sortedItems = React.useMemo(
    () => (caseData?.items || []).slice().sort((a: any, b: any) => b.price - a.price),
    [caseData]
  );

  const getRowHeight = (): number | null => {
    if (isMobile) {
      const mobileHeights: Record<number, number> = isShortMobile
        ? { 1: 112, 2: 100, 3: 84, 4: 70 }
        : { 1: 112, 2: 100, 3: 90, 4: 80 };
      return mobileHeights[amount] || 80;
    }
    return amount >= 3 ? 150 : null;
  };

  const getColumns = (idx: number): number => {
    if (isMobile || amount === 1) return 1;
    if (amount === 3) return idx < 2 ? 2 : 1;
    return 2;
  };

  function handleChangeAmount(next: 1 | 2 | 3 | 4) {
    if (state !== '' && state !== 'win') return;
    if (next === amount && state === '') return;
    clearPhaseTimers();
    setState('');
    setSpinStage('idle');
    setSuperReels([]);
    setSuperFlags([]);
    if (caseData?.items?.length) {
      const fresh: any[][] = [];
      for (let i = 0; i < next; i++) {
        fresh[i] = generateCaseReel(caseData.items);
      }
      setReels(fresh);
    }
    setAmount(next);
  }

  function toggleFastOpen() {
    if (state !== '' && state !== 'win') return;
    setWinTime((prev) => (prev === 1500 ? 3000 : 1500));
    setSpinTime((prev) => (prev === 3000 ? 7000 : 3000));
  }

  function startSpinWithWinners(winners: any[], finalBalance?: number) {
    if (!caseData?.items?.length) return;
    clearPhaseTimers();
    unlockAndPreloadAudio();

    const randOffset = Math.floor(Math.random() * 129) - 64;
    const randSuperOffset = Math.floor(Math.random() * 129) - 64;

    const nextStage1Reels: any[][] = [];
    const nextStage2Reels: Array<any[] | null> = [];
    const nextSuperFlags: boolean[] = [];

    for (let i = 0; i < amount; i++) {
      const w = winners[i];
      const isSuper = Boolean(w?.super);
      const base = generateCaseReel(caseData.items);
      const prepared = injectSuperRTeasers(base, caseData.items, isSuper, Math.random);
      prepared[50] = isSuper ? { ...SUPER_R_STILL_ITEM } : w;
      nextStage1Reels[i] = prepared;
      nextSuperFlags[i] = isSuper;
      nextStage2Reels[i] = isSuper ? buildSuperReel(caseData.items, w, Math.random, 56) : null;
    }

    const hasAnySuper = nextSuperFlags.some(Boolean);
    const dur = spinTime || 7000;
    const extraSuperMs = hasAnySuper ? SUPER_R_DURATION_MS + dur : 0;

    setOffset(randOffset);
    setSuperOffset(randSuperOffset);
    setWinnings(winners);
    setReels(nextStage1Reels);
    setSuperReels(nextStage2Reels);
    setSuperFlags(nextSuperFlags);
    setSpinSeq((s) => s + 1);
    setSpinStage('stage1');
    setState('spinning');

    // Unified Master Clock for ALL simultaneous Jackpots -> 0ms drift between 2, 3, or 4 Jackpots!
    if (hasAnySuper) {
      phaseTimersRef.current.push(
        window.setTimeout(() => {
          setSpinStage('reveal');
          playSpinRare();
        }, dur)
      );
      phaseTimersRef.current.push(
        window.setTimeout(() => {
          setSpinStage('stage2');
        }, dur + SUPER_R_DURATION_MS)
      );
    }

    phaseTimersRef.current.push(
      window.setTimeout(() => {
        setState('win');
        setSpinStage('idle');
        if (typeof finalBalance === 'number') {
          setBalanceLocal(finalBalance);
        }
      }, dur + extraSuperMs + 500)
    );

    phaseTimersRef.current.push(
      window.setTimeout(() => {
        setState('');
      }, dur + extraSuperMs + winTime)
    );
  }

  /* 1:1 Client-Side Instant DEMO OPEN (works even when logged out!) */
  function handleDemoOpen() {
    if ((state !== '' && state !== 'win') || !caseData?.items?.length) return;
    const asc = caseData.items.slice().sort((a: any, b: any) => a.price - b.price);
    const superPool = caseData.items.filter((it: any) => it.super);
    const winners: any[] = [];

    if (new URLSearchParams(window.location.search).has('testsuper') && superPool.length) {
      for (let i = 0; i < amount; i++) {
        winners.push(superPool[Math.floor(Math.random() * superPool.length)]);
      }
      startSpinWithWinners(winners);
      return;
    }

    const totalProb = asc.reduce((s: number, x: any) => s + Number(x.probability || 0), 0) || 100;
    for (let i = 0; i < amount; i++) {
      let roll = Math.random() * totalProb;
      let picked = asc[asc.length - 1];
      for (const it of asc) {
        roll -= Number(it.probability || 0);
        if (roll <= 0) {
          picked = it;
          break;
        }
      }
      winners.push(picked);
    }
    startSpinWithWinners(winners);
  }

  /* 1:1 Real Provably Fair OPEN CASE */
  async function handleRealOpen() {
    if ((state !== '' && state !== 'win') || !caseData) return;
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    clearPhaseTimers();
    setState('loading');
    try {
      const res = await apiFetch(`/api/cases/${caseData.slug}/open`, {
        method: 'POST',
        body: JSON.stringify({ amount, count: amount }),
      });
      const list = res.results || res.pulls;
      if (!Array.isArray(list) || !list.length) {
        setState('');
        return;
      }
      const winners = list.map((p: any) => p.item);
      startSpinWithWinners(winners, res.balance);
    } catch (err: any) {
      setState('');
      toast(err.message, 'error');
    }
  }

  if (!loading && !caseData) {
    return (
      <CasesShell opening>
        <div className="hr-cases-none">
          Case not found — <Link to="/cases" className="gold">Return to Cases</Link>
        </div>
      </CasesShell>
    );
  }

  const totalCost = (caseData?.price || 0) * amount;
  const isFast = spinTime === 3000;
  const isBusy = state === 'loading' || state === 'spinning';

  return (
    <CasesShell opening>
      <div className="hr-case-open-page fadein">
        {/* Top Controls Row: BACK TO CASES + FAST OPEN Toggle */}
        <div className="hr-case-top-controls">
          <button type="button" className="bevel-light hr-case-back">
            <svg xmlns="http://www.w3.org/2000/svg" width="5" height="8" viewBox="0 0 5 8" fill="none">
              <path
                d="M0.4976 4.00267C0.4976 3.87722 0.545618 3.75178 0.641454 3.65613L3.65872 0.646285C3.85066 0.454819 4.16185 0.454819 4.35371 0.646285C4.54556 0.837673 4.4976 1.00269 4.4976 1.33952L4.4976 4.00267L4.4976 6.50269C4.4976 7.00269 4.54547 7.16764 4.35361 7.35902C4.16175 7.55057 3.85056 7.55057 3.65863 7.35902L0.641361 4.34921C0.545509 4.25352 0.4976 4.12808 0.4976 4.00267Z"
                fill="#ADA3EF"
              />
            </svg>
            <span className="hr-back-long">BACK TO CASES</span>
            <span className="hr-back-short">BACK</span>
            <Link to="/cases" className="gamemode-link" aria-label="Back to cases" />
          </button>

          <div className="hr-mobile-head">
            <p className="hr-mobile-name">{caseData?.name}</p>
            <div className="hr-mobile-cost">
              <img src="/assets/icons/coin.png" height={13} alt="" />
              {formatCasePrice(totalCost)}
            </div>
          </div>

          <button
            type="button"
            className="hr-view-contents"
            title="What's inside"
            aria-label="What's inside this case"
            onClick={() => setContentsOpen(true)}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="10" viewBox="0 0 11 7" fill="none">
              <path
                d="M5.5 0C3.39833 0 1.49243 1.14984 0.0860693 3.01749C-0.0286898 3.1705 -0.0286898 3.38427 0.0860693 3.53728C1.49243 5.40718 3.39833 6.55702 5.5 6.55702C7.60167 6.55702 9.50757 5.40718 10.9139 3.53953C11.0287 3.38652 11.0287 3.17275 10.9139 3.01974C9.50757 1.14984 7.60167 0 5.5 0ZM5.65076 5.58719C4.25565 5.67495 3.10356 4.52511 3.19132 3.12775C3.26332 1.97566 4.19715 1.04183 5.34924 0.969827C6.74435 0.88207 7.89644 2.03191 7.80868 3.42927C7.73443 4.57911 6.8006 5.51294 5.65076 5.58719ZM5.58101 4.52061C4.82945 4.56786 4.2084 3.94906 4.2579 3.1975C4.29615 2.57645 4.80019 2.07467 5.42124 2.03416C6.1728 1.98691 6.79385 2.60571 6.74435 3.35727C6.70385 3.98057 6.19981 4.48236 5.58101 4.52061Z"
                fill="#9A90D1"
              />
            </svg>
          </button>

          <div
            className={`hr-case-fast ${isFast ? 'on' : ''}`}
            title="Fast open"
            onClick={toggleFastOpen}
          >
            <span className="hr-fast-toggle">
              <FastToggle active={isFast} toggle={toggleFastOpen} />
            </span>
            <p className="hr-fast-text">FAST OPEN</p>
            <svg
              className="hr-fast-bolt"
              xmlns="http://www.w3.org/2000/svg"
              width="12"
              height="16"
              viewBox="0 0 12 16"
              aria-label="Fast open"
            >
              <path d="M7.2 0L0 9.2h4.6L3.6 16 12 6.4H7.1L7.2 0z" />
            </svg>
          </div>
        </div>

        {!loading && caseData && (
          <div className="hr-mobile-info">
            <CaseTitle name={caseData.name} full />
            <div className="cost">
              <img src="/assets/icons/coin.png" height={15} alt="" />
              {formatCasePrice(totalCost)}
            </div>
          </div>
        )}

        {/* Main Case Content Container */}
        <div className="hr-case-content-container">
          <div className="hr-case-open-container">
            {!loading && caseData && (
              <>
                <div className="hr-case-image">
                  <div className="hr-image-wrapper">
                    <img src={caseData.img} alt={caseData.name} />
                  </div>
                  <Link to="/docs/provably" className="provably">
                    PROVABLY FAIR
                  </Link>
                </div>

                <div className="hr-controls-container">
                  <span className="hr-title-wrapper">
                    <CaseTitle name={caseData.name} />
                  </span>

                  <div className="cost hr-controls-cost hide">
                    <img src="/assets/icons/coin.png" height={15} alt="" />
                    {formatCasePrice(totalCost)}
                  </div>

                  <div className="hr-case-amount">
                    {([1, 2, 3, 4] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`hr-amount-btn ${amount === n ? 'active' : ''}`}
                        disabled={isBusy}
                        onClick={() => handleChangeAmount(n)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="bevel-light hr-demo-btn"
                    disabled={isBusy}
                    onClick={handleDemoOpen}
                  >
                    DEMO OPEN
                  </button>

                  <button
                    type="button"
                    className={`bevel-gold hr-open-btn ${isBusy ? 'active' : ''}`}
                    disabled={isBusy}
                    onClick={handleRealOpen}
                  >
                    {isBusy ? (
                      <div className="hr-loader-container">
                        <div className="hr-case-loader" />
                        <p>OPENING CASE</p>
                      </div>
                    ) : (
                      <p>OPEN CASE</p>
                    )}
                  </button>
                </div>

                <div className="hr-case-items-strip">
                  {(caseData.items || []).map((it: any, idx: number) => (
                    <div key={it.id || idx} className="hr-item-slot">
                      <CaseItemCard item={it} />
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Floating Spotlight Multi-Spinner Grid OR Winnings Stage */}
          <div className="hr-case-spinner-outer">
            {!loading &&
              caseData &&
              (state !== 'win' ? (
                (() => {
                  const firstSuperIdx = superFlags.findIndex(Boolean);
                  return Array.from({ length: amount }).map((_, idx) => (
                    <CaseSpinner
                      key={`${slug}-${amount}-${idx}`}
                      spinTime={spinTime}
                      stage1Offset={offset}
                      stage2Offset={superOffset}
                      stage1Reel={reels[idx] || generateCaseReel(caseData.items)}
                      stage2Reel={superReels[idx] || null}
                      hasSuperWinner={Boolean(superFlags[idx])}
                      spinStage={spinStage}
                      spinSeq={spinSeq}
                      isStage1TickMaster={idx === 0}
                      isStage2TickMaster={idx === firstSuperIdx}
                      height={getRowHeight()}
                      columns={getColumns(idx)}
                    />
                  ));
                })()
              ) : (
                <div className={`hr-winnings ${winnings.length > 1 ? 'multi' : ''}`}>
                  {winnings.map((w, idx) => (
                    <div key={idx} className="hr-win-slot">
                      <WinItemCard item={w} />
                    </div>
                  ))}
                </div>
              ))}
          </div>
        </div>
      </div>

      {contentsOpen &&
        caseData &&
        createPortal(
          <div className="hr-contents-modal" onClick={() => setContentsOpen(false)}>
            <div className="hr-contents-box" onClick={(e) => e.stopPropagation()}>
              <div className="hr-contents-header">
                <p className="hr-contents-title">
                  {caseData.name}{' '}
                  <span className="hr-contents-count">· {sortedItems.length} ITEMS</span>
                </p>
                <button
                  type="button"
                  className="bevel-light hr-contents-close"
                  onClick={() => setContentsOpen(false)}
                >
                  X
                </button>
              </div>
              <div className="hr-contents-grid">
                {sortedItems.map((it: any, idx: number) => (
                  <div key={it.id || idx} className="hr-contents-slot">
                    <CaseItemCard item={it} grid />
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
    </CasesShell>
  );
};
