import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatCents, rarityTier, raritySword } from '../utils/format';
import {
  playSound,
  playSpinRare,
  playSpinTick,
  unlockAndPreloadAudio,
  generateCaseReel,
  injectSuperRTeasers,
  buildSuperReel,
  createSeededRng,
  SUPER_R_STILL_ITEM,
  SUPER_R_DURATION_MS,
} from '../utils/sound';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import { CountUp, RoundCount, SplashLoader } from '../components/HugoPrimitives';
import { HugoEmblem3D, HugoJackpotEmblem } from '../components/HugoBrand';
import './Cases.css';
import './Battles.css';

type BattleUiState = 'WAITING' | 'EOS' | 'ROLLING' | 'WINNERS';

/* --- 1:1 Vertical Glowing Vector Brackets (Fe in battle-fa48ef74.js) --- */
const VerticalBracket: React.FC<{
  side: 'left' | 'right';
  tone: 'silver' | 'gold' | 'green' | 'red';
  fade?: boolean;
  uid: string;
}> = ({ side, tone, fade = false, uid }) => {
  const colorMap = {
    silver: '#9296D6',
    gold: '#FFBA00',
    green: '#59E878',
    red: '#F95151',
  };
  const midColor = colorMap[tone];
  const gradId = `ba-grad-${uid}-${side}`;
  return (
    <svg
      className={`${side === 'left' ? 'ba-left-dec' : 'ba-right-dec'} ${fade ? 'ba-dec-fade' : ''}`}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 23 375"
      fill="none"
      aria-hidden="true"
    >
      <path
        opacity="0.52"
        stroke={`url(#${gradId})`}
        strokeWidth="1.5"
        d="M1 375V213.414C1 212.685 1.26538 211.981 1.74655 211.434L21.2767 189.211C22.2647 188.086 22.273 186.406 21.296 185.272L1.72723 162.56C1.25807 162.015 1 161.32 1 160.601V0"
      />
      <defs>
        <linearGradient id={gradId} x1="12" y1="0" x2="12" y2="375" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7B5532" stopOpacity="0" />
          <stop offset="0.495" stopColor={midColor} />
          <stop offset="1" stopColor="#CE9D18" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
};

/* --- 1:1 45-degree Rotated Diamond Divider between Adjacent Columns (Kt in battle-fa48ef74.js) --- */
const BattleDiamond: React.FC<{
  kind: 'swords' | 'hands' | 'team-blue' | 'team-yellow';
  adjacentWinner?: boolean;
}> = ({ kind, adjacentWinner = false }) => {
  if (kind === 'hands') {
    return (
      <div className="ba-diamond hands" aria-hidden="true">
        <div className="ba-diamond-inner">
          <svg width="20" height="19" viewBox="0 0 22 21" fill="none">
            <path d="M11.7426 0.567534L11.5974 0.422358C10.9663 -0.208707 9.96801 -0.109389 9.41016 0.565592L10.5769 1.73315L11.7426 0.567534Z" fill="#59E878" />
            <path d="M20.9701 13.8812L19.622 12.5334C18.701 13.4547 16.7123 15.4438 15.1491 17.0062C14.4051 17.7504 13.5439 18.3442 12.5869 18.7743L14.333 20.52C14.575 20.762 14.9674 20.762 15.2094 20.5199L20.9701 14.7576C21.2122 14.5155 21.2121 14.1232 20.9701 13.8812Z" fill="#59E878" />
            <path d="M19.2571 11.1464C20.5584 9.74368 18.6191 7.80141 17.2168 9.10399L17.726 8.59302C19.0273 7.18902 17.0883 5.24811 15.6822 6.55064L16.195 6.03968C17.4973 4.63448 15.5546 2.69468 14.1511 3.99693L14.6639 3.48633C15.967 2.08039 14.0215 0.141792 12.62 1.44362L11.4536 2.60995L12.4748 3.63184C13.9713 5.08909 13.1934 7.73527 11.1523 8.15134C10.9589 9.12774 10.1012 9.99673 9.11236 10.1931C8.91889 11.1714 8.05965 12.041 7.06837 12.2365C6.64362 14.2767 4.02125 15.0568 2.54974 13.5545L1.52929 12.5334L0.181521 13.8811C-0.0605347 14.1231 -0.0604934 14.5155 0.181563 14.7575L5.94555 20.52C6.1876 20.7619 6.58 20.7619 6.82198 20.5198L9.04514 18.2957C11.0059 18.2957 12.8873 17.5165 14.2739 16.1295C16.3791 14.0254 19.2571 11.1464 19.2571 11.1464Z" fill="#59E878" />
            <path d="M3.42728 12.6786C4.83202 13.9813 6.77302 12.0399 5.4711 10.6359C6.87593 11.9385 8.81684 9.9972 7.51493 8.59315C8.91859 9.89627 10.8559 7.95193 9.55515 6.55078C10.9581 7.85286 12.9016 5.91343 11.5989 4.50803L8.53682 1.44376C7.96991 0.880075 7.0563 0.880075 6.49303 1.44376C5.92968 2.00744 5.92968 2.92283 6.49303 3.48651L7.00214 3.9971C5.6005 2.69358 3.6543 4.64122 4.96195 6.03985L5.47106 6.55078C4.06694 5.24762 2.1252 7.18928 3.42728 8.59315L3.90871 9.07433C2.49066 7.83017 0.609569 9.76299 1.89616 11.1465L3.42728 12.6786Z" fill="#59E878" />
          </svg>
        </div>
      </div>
    );
  }

  if (kind === 'team-blue' || kind === 'team-yellow') {
    const color = kind === 'team-blue' ? '#3EC5FF' : '#DFFF18';
    return (
      <div className={`ba-diamond ${kind}`} aria-hidden="true">
        <div className="ba-diamond-inner">
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none">
            <path d="M3 2H7.5V8.2H12.5V2H17V18H12.5V11.8H7.5V18H3V2Z" fill={color} />
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div className={`ba-diamond swords ${adjacentWinner ? 'green' : ''}`} aria-hidden="true">
      <div className="ba-diamond-inner">
        <svg xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 22 22" fill="none">
          <path
            d="M0.616047 20.7625C0.480955 20.6274 0.373794 20.467 0.300683 20.2905C0.227571 20.114 0.189941 19.9249 0.189941 19.7338C0.189941 19.5428 0.227571 19.3536 0.300683 19.1771C0.373794 19.0006 0.480955 18.8402 0.616047 18.7051L3.70216 15.6189L1.64475 13.5615C1.37192 13.2887 1.21865 12.9186 1.21865 12.5328C1.21865 12.1469 1.37192 11.7769 1.64475 11.5041C1.91758 11.2312 2.28761 11.078 2.67345 11.078C3.05929 11.078 3.42933 11.2312 3.70216 11.5041L9.87448 17.6763C10.1473 17.9491 10.3006 18.3192 10.3006 18.705C10.3006 19.0909 10.1474 19.4609 9.87453 19.7338C9.6017 20.0066 9.23166 20.1599 8.84581 20.1599C8.45996 20.1599 8.08992 20.0066 7.81707 19.7338L5.75967 17.6763L2.67345 20.7625C2.53836 20.8976 2.37799 21.0048 2.20148 21.0779C2.02497 21.151 1.8358 21.1886 1.64475 21.1886C1.4537 21.1886 1.26452 21.151 1.08802 21.0779C0.911514 21.0048 0.751137 20.8976 0.616047 20.7625ZM20.1403 0.188232H17.5104C17.2319 0.188236 16.9649 0.298865 16.768 0.495783L6.21579 11.0479L10.3305 15.163L20.8832 4.61028C21.0799 4.41338 21.1903 4.14644 21.1903 3.86813V1.23825C21.1903 0.959769 21.0797 0.692692 20.8828 0.495776C20.6859 0.298859 20.4188 0.188232 20.1403 0.188232ZM17.6781 15.6189L19.7355 13.5615C20.0083 13.2887 20.1616 12.9186 20.1616 12.5328C20.1616 12.1469 20.0083 11.7769 19.7355 11.5041C19.4627 11.2312 19.0927 11.078 18.7068 11.078C18.321 11.078 17.9509 11.2312 17.6781 11.5041L11.5058 17.6763C11.3707 17.8114 11.2635 17.9718 11.1904 18.1483C11.1173 18.3248 11.0797 18.514 11.0796 18.705C11.0796 19.0909 11.2329 19.4609 11.5057 19.7338C11.7786 20.0066 12.1486 20.1599 12.5345 20.1599C12.9203 20.1599 13.2904 20.0066 13.5632 19.7338L15.6206 17.6763L18.7068 20.7625C18.9796 21.0353 19.3497 21.1886 19.7355 21.1886C20.1214 21.1886 20.4914 21.0353 20.7642 20.7625C21.037 20.4897 21.1903 20.1196 21.1903 19.7338C21.1903 19.348 21.037 18.9779 20.7642 18.7051L17.6781 15.6189ZM3.86984 0.188232H1.23997C0.961485 0.188232 0.694409 0.298859 0.497492 0.495776C0.300575 0.692692 0.189949 0.959769 0.189949 1.23825V3.86813C0.189937 4.00604 0.217091 4.14259 0.269861 4.27001C0.322631 4.39742 0.399983 4.51319 0.497499 4.6107L5.09091 9.20401L9.20562 5.08898L4.61231 0.495783C4.4154 0.298865 4.14832 0.188236 3.86984 0.188232Z"
            fill={adjacentWinner ? '#59E878' : '#FCA31E'}
          />
        </svg>
      </div>
    </div>
  );
};

/* --- 1:1 Synchronized Vertical Battle Reel Spinner (na + Ft in battle-fa48ef74.js) ---
 * Key fix: Track translateY + all 56 slot scale/opacity spotlight WAAPI animations +
 * DOMMatrixReadOnly audio tick watcher are committed & launched in the EXACT same
 * useLayoutEffect tick so zero frames are dropped and spotlight scaling matches the
 * track position pixel-for-pixel.
 */
interface BattleSeatReelProps {
  battleId: string;
  seatSlot: number;
  round: number;
  caseItems: any[];
  winner: any;
  isRoundWinner: boolean;
  isStage1TickMaster: boolean;
  isStage2TickMaster: boolean;
  onSuperStageChange: (slot: number, active: boolean) => void;
}

interface ActiveSpinSpec {
  id: number;
  reel: any[];
  jitter: number;
  animateOutcomeBar: boolean;
  isStage2: boolean;
}

const SPIN_DURATION_MS = 5000;
const SLOT_SIZE = 100;
const SLOT_GAP = 35;
const SLOT_STEP = SLOT_SIZE + SLOT_GAP;

const BattleSeatReel: React.FC<BattleSeatReelProps> = ({
  battleId,
  seatSlot,
  round,
  caseItems,
  winner,
  isRoundWinner,
  isStage1TickMaster,
  isStage2TickMaster,
  onSuperStageChange,
}) => {
  const colRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const slotImgRefs = useRef<Array<HTMLElement | null>>([]);
  const slotBackRefs = useRef<Array<HTMLImageElement | null>>([]);

  const [spin, setSpin] = useState<ActiveSpinSpec | null>(null);
  const [superActive, setSuperActive] = useState(false);

  const timersRef = useRef<number[]>([]);
  const stopTicksRef = useRef<() => void>(() => {});
  const startedKeyRef = useRef<string>('');
  const spinCounterRef = useRef<number>(0);
  const isRoundWinnerRef = useRef<boolean>(isRoundWinner);
  isRoundWinnerRef.current = isRoundWinner;

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      stopTicksRef.current();
    };
  }, [clearTimers]);

  // 1. Prepare deterministic reel + Stage 2/3 Jackpot choreography synchronously before paint
  useLayoutEffect(() => {
    if (!round || !winner) return;
    const roundKey = `${battleId}-${seatSlot}-${round}`;
    if (startedKeyRef.current === roundKey) return;
    startedKeyRef.current = roundKey;

    clearTimers();
    setSuperActive(false);
    stopTicksRef.current();
    onSuperStageChange(seatSlot, false);

    const pool = caseItems?.length ? caseItems : [winner];
    const reelRng = createSeededRng(`${battleId}-${seatSlot}-${round}-reel`);
    const teaserRng = createSeededRng(`${battleId}-${seatSlot}-${round}-teaser`);
    const jitterRng = createSeededRng(`${battleId}-${round}-jitter`);

    const base = generateCaseReel(pool, { random: reelRng });
    const isSuper = Boolean(winner?.super);
    const prepared = injectSuperRTeasers(base, pool, isSuper, teaserRng);
    prepared[50] = isSuper ? { ...SUPER_R_STILL_ITEM } : winner;

    const jitter = Math.round(jitterRng() * 96 - 48);
    slotImgRefs.current = [];
    slotBackRefs.current = [];
    spinCounterRef.current += 1;
    setSpin({
      id: spinCounterRef.current,
      reel: prepared,
      jitter,
      animateOutcomeBar: !isSuper,
      isStage2: false,
    });

    if (isSuper) {
      // Stage 2: Clean HugoGambling Jackpot Emblem reveal + golden surge + synced spin_rare.mp3 (2600ms)
      timersRef.current.push(
        window.setTimeout(() => {
          onSuperStageChange(seatSlot, true);
          setSuperActive(true);
          if (isStage2TickMaster) playSpinRare();
        }, SPIN_DURATION_MS)
      );

      // Stage 3: Pure Super Golden Reel respin (5000ms) + outcome sweep bar
      timersRef.current.push(
        window.setTimeout(() => {
          setSuperActive(false);
          const superRng = createSeededRng(`${battleId}-${seatSlot}-${round}-super`);
          const superJitterRng = createSeededRng(`${battleId}-${round}-super-jitter`);
          const superReel = buildSuperReel(pool, winner, superRng, 56);
          const nextJitter = Math.round(superJitterRng() * 96 - 48);
          slotImgRefs.current = [];
          slotBackRefs.current = [];
          spinCounterRef.current += 1;
          setSpin({
            id: spinCounterRef.current,
            reel: superReel,
            jitter: nextJitter,
            animateOutcomeBar: true,
            isStage2: true,
          });
        }, SPIN_DURATION_MS + SUPER_R_DURATION_MS)
      );
    }
  }, [battleId, seatSlot, round, winner, caseItems, isStage2TickMaster, clearTimers, onSuperStageChange]);

  // 2. Synchronized WAAPI vertical spin + unified 60fps real-time optical spotlight & audio tick loop!
  // Drives EVERY slot's scale/opacity directly from the live DOMMatrix m42 track position so fast spin,
  // slow suspense creep, overshoot near-miss, and snap-back are 100% locked with zero phase drift.
  useLayoutEffect(() => {
    if (!spin) return;
    const track = trackRef.current;
    const col = colRef.current;
    const bar = barRef.current;
    if (!track || !col) return;

    unlockAndPreloadAudio();
    const viewportH = col.clientHeight || 400;
    const viewportCenterY = viewportH / 2;
    const centerOffset = Math.round(viewportCenterY - (SLOT_SIZE + SLOT_GAP + SLOT_SIZE / 2));
    const startY = SLOT_STEP - centerOffset;
    const endY = 49 * SLOT_STEP - centerOffset;
    const jitter = spin.jitter;

    track.getAnimations().forEach((a) => a.cancel());
    bar?.getAnimations().forEach((a) => a.cancel());

    // Launch exact HugoGambling 4-keyframe vertical overshoot + 250ms suspense hold + snap-back
    track.animate(
      [
        { transform: `translateY(${-startY}px)`, offset: 0, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateY(${-endY - jitter}px)`, offset: 0.9, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateY(${-endY - jitter}px)`, offset: 0.95, easing: 'cubic-bezier(.05,.85,.3,1)' },
        { transform: `translateY(${-endY}px)`, offset: 1, easing: 'cubic-bezier(.05,.85,.3,1)' },
      ],
      { duration: SPIN_DURATION_MS, fill: 'forwards' }
    );

    // Unified 60fps real-time spotlight + Web Audio tick tracker
    stopTicksRef.current();
    let rafId = 0;
    let lastSlotIdx: number | null = null;
    const endTime = performance.now() + SPIN_DURATION_MS + 180;
    const slotCount = spin.reel.length;

    const shouldFireTicks = spin.isStage2 ? isStage2TickMaster : isStage1TickMaster;
    const applySpotlight = (trackY: number) => {
      if (shouldFireTicks) {
        const centerSlot = Math.round((viewportCenterY - SLOT_SIZE / 2 - trackY) / SLOT_STEP);
        if (lastSlotIdx !== null && centerSlot !== lastSlotIdx) {
          playSpinTick();
        }
        lastSlotIdx = centerSlot;
      }

      for (let idx = 0; idx < slotCount; idx++) {
        const imgEl = slotImgRefs.current[idx];
        const backEl = slotBackRefs.current[idx];
        if (!imgEl) continue;

        const slotCenterY = trackY + idx * SLOT_STEP + SLOT_SIZE / 2;
        const dist = Math.abs(slotCenterY - viewportCenterY);
        const prox = Math.max(0, 1 - dist / (SLOT_STEP * 0.95));
        const smooth = prox * prox * (3 - 2 * prox);

        const sc = 0.72 + 0.52 * smooth;
        const op = 0.36 + 0.64 * smooth;
        imgEl.style.transform = `scale(${sc.toFixed(3)})`;
        imgEl.style.opacity = op.toFixed(3);
        if (backEl) {
          backEl.style.opacity = (0.36 + 0.44 * smooth).toFixed(3);
        }
      }
    };

    const tickLoop = () => {
      if (!trackRef.current) return;
      const tr = getComputedStyle(trackRef.current).transform;
      const mat = tr && tr !== 'none' ? new DOMMatrixReadOnly(tr) : null;
      const trackY = mat ? mat.m42 : -startY;
      applySpotlight(trackY);

      if (performance.now() < endTime) {
        rafId = requestAnimationFrame(tickLoop);
      } else {
        // Lock final resting state squarely on winning slot 50
        applySpotlight(-endY);
      }
    };

    applySpotlight(-startY);
    rafId = requestAnimationFrame(tickLoop);
    stopTicksRef.current = () => cancelAnimationFrame(rafId);

    // Bottom round win/loss gradient sweep bar (green #59E878 vs red #F95151 right after landing)
    if (spin.animateOutcomeBar && bar) {
      const grad = isRoundWinnerRef.current
        ? 'linear-gradient(90deg, rgba(89, 232, 120, 0.00) 0%, #59E878 100%)'
        : 'linear-gradient(90deg, rgba(249, 81, 81, 0.00) 0%, #F95151 100%)';
      bar.animate(
        [
          { background: grad, width: '0%', offset: 0, easing: 'ease' },
          { background: grad, width: '100%', offset: 0.7, easing: 'ease-out' },
          { background: grad, width: '100%', offset: 1, easing: 'ease-out' },
        ],
        { delay: SPIN_DURATION_MS, duration: 1500, fill: 'none' }
      );
    }

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [spin, isStage1TickMaster, isStage2TickMaster]);

  const activeReel = spin?.reel || [];

  return (
    <>
      <div ref={colRef} className="ba-reel-col">
        <div ref={trackRef} className="ba-reel-track">
          {activeReel.map((it: any, rIdx: number) => {
            const isSuperSlot = it?.id === 'super' || it?.id === 'teaser' || Boolean(it?.isSuperEmblem);
            const isLocal = Boolean(it?.local);
            const safeImg = it?.img || raritySword(it?.price || 0);
            return (
              <div key={`${spin?.id ?? 0}-${rIdx}`} className="ba-reel-slot">
                {isSuperSlot ? (
                  <div
                    ref={(el) => {
                      slotImgRefs.current[rIdx] = el;
                    }}
                    className="ba-reel-slot-img ba-jp-slot-wrap"
                  >
                    <HugoJackpotEmblem size={108} active={rIdx === 50 && superActive} />
                  </div>
                ) : (
                  <img
                    ref={(el) => {
                      slotImgRefs.current[rIdx] = el;
                    }}
                    className="ba-reel-slot-img"
                    src={safeImg}
                    height={isLocal ? 120 : 104}
                    alt={it?.name || ''}
                    draggable={false}
                    onError={(e) => {
                      const target = e.currentTarget;
                      if (!target.dataset.fb) {
                        target.dataset.fb = '1';
                        target.src = raritySword(it?.price || 0);
                      }
                    }}
                  />
                )}
                {!isLocal && !isSuperSlot && (
                  <img
                    ref={(el) => {
                      slotBackRefs.current[rIdx] = el;
                    }}
                    className="ba-reel-slot-back"
                    src={raritySword(it?.price || 0)}
                    height={94}
                    alt=""
                    draggable={false}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="ba-round-bar">
        <div ref={barRef} className="ba-round-bar-fill" />
      </div>
    </>
  );
};

export const BattleArenaPage: React.FC = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, socket, apiFetch, toast, setBalanceLocal, setAuthModalOpen, subscribeWs } = useApp();

  const [battle, setBattle] = useState<any>(null);
  const [casesCatalog, setCasesCatalog] = useState<any[]>([]);
  const [casesLoaded, setCasesLoaded] = useState(false);
  const [superSeats, setSuperSeats] = useState<Record<number, boolean>>({});
  const [sharedCooldown, setSharedCooldown] = useState(false);
  const [busySlot, setBusySlot] = useState<number | null>(null);
  const [recreating, setRecreating] = useState(false);

  const prevStatusRef = useRef<string | null>(null);
  const userRef = useRef(user);
  userRef.current = user;

  const privKey = searchParams.get('pk') || battle?.privKey || undefined;
  const caseMap = useMemo(() => new Map(casesCatalog.map((c) => [c.slug, c])), [casesCatalog]);

  useEffect(() => {
    apiFetch('/api/cases')
      .then((d) => {
        setCasesCatalog(d.cases || []);
        setCasesLoaded(true);
      })
      .catch(() => setCasesLoaded(true));
  }, [apiFetch]);

  useEffect(() => {
    setSuperSeats({});
    prevStatusRef.current = null;
    apiFetch(`/api/battles/${id}`)
      .then((d) => {
        setBattle(d.battle);
        prevStatusRef.current = d.battle?.status || null;
      })
      .catch(() => {});

    return subscribeWs('battle:update', (p) => {
      if (p.battle?.id !== id) return;
      const next = p.battle;
      setBattle(next);
      if (prevStatusRef.current !== 'ended' && next.status === 'ended') {
        const me = userRef.current;
        const mySeat = me ? next.seats?.find((s: any) => s.user?.id === me.id) : null;
        const iWon = !mySeat || next.gamemode === 'group' || next.winnerTeam === mySeat.team;
        playSound(iWon ? 'win' : 'lose', 0.8);
      }
      prevStatusRef.current = next.status;
    });
  }, [id, apiFetch, subscribeWs]);

  const handleSuperStageChange = useCallback((slot: number, active: boolean) => {
    setSuperSeats((prev) => (prev[slot] === active ? prev : { ...prev, [slot]: active }));
  }, []);

  const isGroup = battle?.gamemode === 'group';
  const battleState: BattleUiState = !battle
    ? 'WAITING'
    : battle.status === 'waiting'
    ? 'WAITING'
    : battle.status === 'ended'
    ? 'WINNERS'
    : Number(battle.currentRound || 0) < 1
    ? 'EOS'
    : 'ROLLING';

  const activeRoundIndex = Math.max(0, (battle?.currentRound || 1) - 1);
  const activeRoundObj =
    battle && battle.currentRound > 0
      ? battle.rounds?.[activeRoundIndex]
      : battle?.status === 'ended' && battle.rounds?.length
      ? battle.rounds[battle.rounds.length - 1]
      : null;

  const activeCaseDef = activeRoundObj
    ? caseMap.get(activeRoundObj.caseSlug)
    : battle?.cases?.[0]
    ? caseMap.get(battle.cases[0])
    : undefined;

  // Determine which team(s) won the active round for the bottom green/red sweep bar
  const roundWinnerTeams = useMemo(() => {
    if (!battle || !activeRoundObj?.pulls?.length) return new Set<number>();
    if (isGroup) return new Set<number>([0]);
    const teamSums = new Map<number, number>();
    for (const p of activeRoundObj.pulls) {
      teamSums.set(p.team, (teamSums.get(p.team) || 0) + Number(p.item?.price || 0));
    }
    const vals = [...teamSums.values()];
    if (!vals.length) return new Set<number>();
    const best = battle.crazy ? Math.min(...vals) : Math.max(...vals);
    const winners = new Set<number>();
    for (const [t, v] of teamSums.entries()) {
      if (v === best) winners.add(t);
    }
    return winners;
  }, [battle, activeRoundObj, isGroup]);

  const firstSuperSlotInRound = useMemo(() => {
    const pulls = activeRoundObj?.pulls || [];
    const hit = pulls.find((p: any) => Boolean(p?.item?.super));
    return hit ? hit.slot : -1;
  }, [activeRoundObj]);

  const isCreator = Boolean(
    user && battle && (battle.creatorId === user.id || battle.seats?.[0]?.user?.id === user.id)
  );

  // 1:1 per-seat action: Creator calls 1 bot into THAT exact seat; non-creator joins THAT exact seat
  async function handleSlotAction(seatSlot: number) {
    if (!user) return setAuthModalOpen(true);
    if (busySlot !== null) return;
    setBusySlot(seatSlot);
    playSound('click', 0.55);
    try {
      if (isCreator) {
        const d = await apiFetch(`/api/battles/${id}/bot`, {
          method: 'POST',
          body: JSON.stringify({ slot: seatSlot, privKey }),
        });
        setBattle(d.battle);
      } else {
        const d = await apiFetch(`/api/battles/${id}/join`, {
          method: 'POST',
          body: JSON.stringify({ slot: seatSlot, privKey }),
        });
        if (d.balance !== undefined) setBalanceLocal(d.balance);
        setBattle(d.battle);
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusySlot(null);
    }
  }

  function getBattleUrl() {
    const base = `${window.location.origin}/battle/${battle?.id}`;
    return privKey ? `${base}?pk=${privKey}` : base;
  }

  async function shareToChat() {
    if (!user) return setAuthModalOpen(true);
    if (sharedCooldown || !battle?.id) return;
    const link = `/battle/${battle.id}${privKey ? `?pk=${privKey}` : ''}`;
    try {
      if (socket?.connected) {
        socket.emit('chat:sendMessage', link);
      } else {
        await apiFetch('/api/chat/en', { method: 'POST', body: JSON.stringify({ content: link }) });
      }
      setSharedCooldown(true);
      playSound('click', 0.4);
      toast('Battle posted in chat.', 'success');
      setTimeout(() => setSharedCooldown(false), 10_000);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(getBattleUrl());
      playSound('click', 0.4);
      toast('Battle link copied. Paste it in chat to show the battle.', 'success');
    } catch {
      toast('Could not copy the link.', 'error');
    }
  }

  async function recreateBattle() {
    if (!user) return setAuthModalOpen(true);
    if (!battle || recreating) return;
    setRecreating(true);
    try {
      const d = await apiFetch('/api/battles/create', {
        method: 'POST',
        body: JSON.stringify({
          mode: battle.mode,
          gamemode: battle.gamemode || (battle.crazy ? 'crazy' : 'standard'),
          crazy: battle.crazy,
          funding: isCreator ? battle.funding || 0 : 0,
          borrow: isCreator ? battle.borrow || 0 : 0,
          minLvl: isCreator ? battle.minLevel || 0 : 0,
          isPrivate: isCreator ? Boolean(battle.isPrivate) : false,
          caseSlugs: battle.cases,
        }),
      });
      setBalanceLocal(d.balance);
      playSound('click', 0.55);
      navigate(d.privKey ? `/battle/${d.battle.id}?pk=${d.privKey}` : `/battle/${d.battle.id}`);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setRecreating(false);
    }
  }

  if (!battle || !casesLoaded) {
    return (
      <div className="ba-page">
        <SplashLoader inline />
      </div>
    );
  }

  const grandTotal = battle.seats.reduce((s: number, seat: any) => s + Number(seat.total || 0), 0);
  const winnersCount = isGroup
    ? battle.seats.length
    : Math.max(1, battle.seats.filter((s: any) => s.team === battle.winnerTeam).length);
  const baseWinnerPayout = Math.floor(grandTotal / winnersCount);
  const entryCost = battle.joinCost ?? battle.totalCost ?? 0;

  // Exact battle_room.js:640 carousel formula (60px cases + 12px gap = 72px step, half = 30px)
  const carouselRoundIdx =
    battleState === 'WINNERS'
      ? Math.max(0, battle.cases.length - 1)
      : Math.max(0, (battle.currentRound || 1) - 1);
  const carouselOffset = 72 * carouselRoundIdx + 30;

  const modeLabel = isGroup ? 'Group' : battle.mode || '1v1';

  return (
    <div className="ba-page fadein">
      {/* 1:1 3-Section Battle Header (battle_room.js zt) */}
      <div className="ba-header">
        <div className="ba-header-sec">
          <Link to="/battles" className="bevel-light hr-case-back">
            <svg xmlns="http://www.w3.org/2000/svg" width="5" height="8" viewBox="0 0 5 8" fill="none">
              <path
                d="M0.4976 4.00267C0.4976 3.87722 0.545618 3.75178 0.641454 3.65613L3.65872 0.646285C3.85066 0.454819 4.16185 0.454819 4.35371 0.646285C4.54556 0.837673 4.4976 1.00269 4.4976 1.33952L4.4976 4.00267L4.4976 6.50269C4.4976 7.00269 4.54547 7.16764 4.35361 7.35902C4.16175 7.55057 3.85056 7.55057 3.65863 7.35902L0.641361 4.34921C0.545509 4.25352 0.4976 4.12808 0.4976 4.00267Z"
                fill="#ADA3EF"
              />
            </svg>
            <span>BACK</span>
          </Link>

          <div className={`ba-mode-pill ${isGroup ? 'group' : ''}`}>
            {isGroup && <img src="/assets/icons/hands.svg" height={15} width={12} alt="" />}
            <span>{modeLabel}</span>
          </div>

          {battle.crazy && (
            <div className="ba-crazy-pill">
              <img src="/assets/icons/crazy.svg" height={14} alt="" />
              <span>CRAZY</span>
            </div>
          )}

          <button
            type="button"
            className="bevel-light ba-share-btn"
            title="Post this battle in chat"
            disabled={sharedCooldown}
            onClick={shareToChat}
          >
            <img src="/assets/icons/send.svg" height={13} width={13} alt="" />
            <span>{sharedCooldown ? 'SHARED' : 'SHARE'}</span>
          </button>

          <button type="button" className="bevel-light ba-share-btn" title="Copy the battle link" onClick={copyLink}>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#ADA3EF"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <span>LINK</span>
          </button>
        </div>

        <div className="ba-header-sec">
          {battleState === 'WAITING' ? (
            <p className="ba-state-text">Waiting for Players...</p>
          ) : battleState === 'EOS' ? (
            <p className="ba-state-text">Waiting for EOS Block #{battle.eosBlockNum || '...'}</p>
          ) : activeCaseDef ? (
            <div className="ba-case-info">
              <span>{activeCaseDef.name}</span>
              <div className="cost ba-header-cost">
                <img src="/assets/icons/coin.png" height={16} alt="" />
                <p>
                  {formatGems(activeCaseDef.price)}
                  <span className="gray">{formatCents(activeCaseDef.price)}</span>
                </p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="ba-header-sec">
          <span className="ba-total-label">TOTAL COST</span>
          <div className="cost ba-header-cost" title="Total cost">
            <img src="/assets/icons/coin.png" height={16} alt="" />
            <p>
              {formatGems(entryCost)}
              <span className="gray">{formatCents(entryCost)}</span>
            </p>
          </div>
        </div>
      </div>

      {/* 1:1 65px Dashed Round Carousel Bar (battle_room.js pa) */}
      <div className="ba-round-info">
        <div className="ba-round-label">
          <RoundCount
            current={battleState === 'WINNERS' ? battle.cases.length : battle.currentRound || 0}
            total={battle.cases.length}
            active={battleState === 'ROLLING' || battleState === 'EOS'}
            wide
          />
        </div>

        <div className="ba-cases-viewport">
          <div className="ba-cases-track" style={{ transform: `translateX(-${carouselOffset}px)` }}>
            {battle.cases.map((slug: string, idx: number) => {
              const c = caseMap.get(slug);
              const isCurrent =
                battleState === 'ROLLING'
                  ? idx === carouselRoundIdx
                  : battleState === 'WINNERS'
                  ? idx === battle.cases.length - 1
                  : idx === 0;
              return (
                <img
                  key={idx}
                  src={c?.img || '/assets/cases-media/public/cases/farm-case.png'}
                  alt={c?.name || slug}
                  width={60}
                  height={60}
                  className={`ba-round-case-img ${isCurrent ? 'active' : ''}`}
                />
              );
            })}
          </div>
        </div>

        <div className="ba-provably-wrap">
          <Link to="/docs/provably" className="provably" style={{ width: 130 }}>
            PROVABLY FAIR
          </Link>
        </div>
      </div>

      {/* 1:1 Multi-Column Battle Spinners + User Unboxed Inventories */}
      <div className={`ba-columns players-${battle.seats.length}`}>
        {battle.seats.map((seat: any, idx: number) => {
          const isWinner = battleState === 'WINNERS' && (isGroup || battle.winnerTeam === seat.team);
          const isLoser = battleState === 'WINNERS' && !isWinner;
          const isReady = (battleState === 'WAITING' || battleState === 'EOS') && Boolean(seat.user);
          const isSuperStage = battleState === 'ROLLING' && Boolean(superSeats[seat.slot]);
          const seatPull = activeRoundObj?.pulls?.find((p: any) => p.slot === seat.slot);
          const caseItemsForRound =
            activeCaseDef?.items || activeRoundObj?.pulls?.map((p: any) => p.item) || [];

          const spinnerTone = isSuperStage
            ? 'super-gold'
            : isWinner
            ? 'green'
            : isLoser
            ? 'red'
            : isReady
            ? 'gold'
            : '';

          const bracketTone: 'silver' | 'gold' | 'green' | 'red' = isSuperStage
            ? 'gold'
            : isWinner
            ? 'green'
            : isLoser
            ? 'red'
            : isReady
            ? 'gold'
            : 'silver';

          const prevSeat = idx > 0 ? battle.seats[idx - 1] : null;
          const sameTeamAsPrev = Boolean(prevSeat && prevSeat.team === seat.team);
          const diamondKind: 'swords' | 'hands' | 'team-blue' | 'team-yellow' = isGroup
            ? 'hands'
            : sameTeamAsPrev
            ? seat.team === 0
              ? 'team-blue'
              : 'team-yellow'
            : 'swords';

          const adjacentWinner =
            battleState === 'WINNERS' &&
            Boolean(
              isGroup ||
                battle.winnerTeam === seat.team ||
                (prevSeat && battle.winnerTeam === prevSeat.team)
            );

          const wonDisplayAmount = isWinner
            ? Math.floor(
                (typeof seat.wonAmount === 'number' && seat.wonAmount > 0
                  ? seat.wonAmount
                  : baseWinnerPayout * (seat.share ?? 1))
              )
            : 0;

          const seatBorderTier =
            !isGroup && battle.mode === '2v2' ? (seat.team === 0 ? 'blueteam' : 'yellowteam') : undefined;

          return (
            <div key={seat.slot} className="ba-col">
              {/* Top 375px Spinner Box (na in battle-fa48ef74.js) */}
              <div className={`ba-spinner-box ${spinnerTone}`}>
                {/* Exact HugoGambling bracket placement: seat 0 -> right only, last seat -> left only, middle -> both */}
                {idx === 0 ? (
                  <VerticalBracket side="right" tone={bracketTone} fade={isSuperStage} uid={`seat-${seat.slot}`} />
                ) : (
                  <>
                    <VerticalBracket side="left" tone={bracketTone} fade={isSuperStage} uid={`seat-${seat.slot}`} />
                    {idx < battle.seats.length - 1 && (
                      <VerticalBracket side="right" tone={bracketTone} fade={isSuperStage} uid={`seat-${seat.slot}`} />
                    )}
                  </>
                )}

                {/* 45-deg Rotated Diamond Divider between Adjacent Columns */}
                {idx > 0 && <BattleDiamond kind={diamondKind} adjacentWinner={adjacentWinner} />}

                {/* WAITING or EOS state */}
                {(battleState === 'WAITING' || battleState === 'EOS') && (
                  <div className="ba-spinner-content">
                    {seat.user ? (
                      <div className="ba-ready-wrap">
                        <HugoEmblem3D size={68} interactive={false} />
                        <p>READY</p>
                      </div>
                    ) : (
                      <div className="ba-waiting-wrap">
                        <img
                          className="ba-wait-icon"
                          src="/assets/icons/waiting.png"
                          width={50}
                          height={50}
                          alt="Waiting"
                        />
                        <p>WAITING</p>
                        <button
                          type="button"
                          className="bevel-gold ba-call-btn"
                          disabled={busySlot !== null}
                          onClick={() => handleSlotAction(seat.slot)}
                        >
                          {isCreator ? 'CALL BOT' : 'JOIN BATTLE'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* ROLLING state — mounted continuously across rounds for seamless 1:1 spins */}
                {battleState === 'ROLLING' &&
                  (seatPull?.item ? (
                    <BattleSeatReel
                      battleId={battle.id}
                      seatSlot={seat.slot}
                      round={battle.currentRound}
                      caseItems={caseItemsForRound}
                      winner={seatPull.item}
                      isRoundWinner={roundWinnerTeams.has(seat.team)}
                      isStage1TickMaster={idx === 0}
                      isStage2TickMaster={seat.slot === firstSuperSlotInRound}
                      onSuperStageChange={handleSuperStageChange}
                    />
                  ) : (
                    <div className="ba-spinner-content">
                      <div className="ba-ready-wrap">
                        <HugoEmblem3D size={68} interactive={false} />
                        <p>NEXT ROUND...</p>
                      </div>
                    </div>
                  ))}

                {/* WINNERS summary state (exact battle_room.js Vt) */}
                {battleState === 'WINNERS' && (
                  <div className="ba-spinner-content ba-user-summary">
                    {isWinner && (
                      <div className="ba-winner-tag">
                        <p>WINNER</p>
                      </div>
                    )}

                    <div className="ba-summary-avatar">
                      {isWinner && (
                        <img className="ba-crown" src="/assets/icons/crown.svg" height={31} width={50} alt="Crown" />
                      )}
                      <Avatar
                        username={seat.user?.username || 'Bot'}
                        xp={seat.user?.xp || 0}
                        size={50}
                        borderTier={seatBorderTier}
                      />
                    </div>

                    <div className="ba-summary-name">
                      <span>{seat.user?.username || 'Bot'}</span>
                      <LevelBadge xp={seat.user?.xp || 0} />
                    </div>

                    <div className="cost ba-summary-cost">
                      <img src="/assets/icons/coin.png" height={16} width={16} alt="" />
                      <CountUp start={0} end={wonDisplayAmount} duration={1000} steps={30} gray />
                    </div>

                    {isWinner && (
                      <button
                        type="button"
                        className="bevel-gold ba-recreate-btn"
                        disabled={recreating}
                        onClick={recreateBattle}
                      >
                        RE-CREATE BATTLE
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom 1:1 Player Info + Unboxed Items Container (ca in battle-fa48ef74.js) */}
              <div className="ba-user-box">
                <div className={`ba-user-info ${seat.user ? 'active' : ''}`}>
                  <Avatar
                    username={seat.user ? seat.user.username : '?'}
                    xp={seat.user?.xp || 0}
                    size={40}
                    borderTier={seat.user ? seatBorderTier : 'dark'}
                  />
                  <div className="ba-name-container">
                    <p className="ba-user-username">{seat.user ? seat.user.username : 'WAITING FOR PLAYER'}</p>
                    {seat.user && <LevelBadge xp={seat.user.xp} />}
                  </div>

                  {seat.user ? (
                    <div className="ba-user-balance">
                      <img src="/assets/icons/coin.png" height={16} width={16} alt="" />
                      <p>
                        {formatGems(seat.total || 0)}
                        <span className="gray">{formatCents(seat.total || 0)}</span>
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="bevel-gold ba-user-call-btn"
                      disabled={busySlot !== null}
                      onClick={() => handleSlotAction(seat.slot)}
                    >
                      {isCreator ? 'CALL BOT' : 'JOIN'}
                    </button>
                  )}
                </div>

                <div className="ba-unboxed-grid">
                  {(seat.items || []).map((it: any, itIdx: number) => {
                    const tier = rarityTier(it?.price || 0);
                    const fallbackSword = raritySword(it?.price || 0);
                    return (
                      <div key={itIdx} className={`cs-item-card grid-mode ${tier}`} style={{ height: 162, minHeight: 162 }}>
                        <img className="cs-item-sword" src={fallbackSword} height={74} alt="" />
                        <div className="cs-item-body">
                          <p className="cs-item-name">{it?.name || 'Item'}</p>
                          <img
                            className="cs-item-img"
                            src={it?.img || fallbackSword}
                            alt={it?.name || ''}
                            style={{ maxHeight: 72 }}
                            onError={(e) => {
                              const target = e.currentTarget;
                              if (!target.dataset.fb) {
                                target.dataset.fb = '1';
                                target.src = fallbackSword;
                              }
                            }}
                          />
                        </div>
                        <div className="cs-item-price">
                          <img src="/assets/icons/coin.png" height={11} alt="" />
                          <span>{formatGems(it?.price || 0)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
