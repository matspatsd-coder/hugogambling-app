import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatGems, formatTimeShort, formatCountdown } from '../utils/format';
import { playSound } from '../utils/sound';
import { Avatar } from './Avatar';
import { LevelBadge } from './LevelBadge';
import { HugoEmblem3D, BrandWordmark } from './HugoBrand';
import './Sidebar.css';

const ROOMS = [
  { id: 'en', label: 'ENGLISH', flag: '/assets/icons/english.png' },
  { id: 'de', label: 'GERMAN', flag: '/assets/icons/german.png' },
  { id: 'tr', label: 'TURKISH', flag: '/assets/icons/turkish.png' },
];

const CHAT_RULES = [
  'Respect all Minecraft players and staff at all times.',
  'No begging for Gems, Rain tips, or in-game server money.',
  'No advertising other servers, external links, or scams.',
  'Keep each language room in its selected language.',
  'No spamming, capslock abuse, or alt-account Rain farming.',
];

const EMOTES = ['🔥', '💎', '👑', '⚔️', '🐉', '💣', '🍀', '💰', '🚀', '🗿', '🎉', '😎', '😭', '😂', '🙏', '👀', '⚡', '❤️', '💚', '🏆', '⛏️'];

export const Sidebar: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    socket,
    socketConnected,
    onlineCount,
    rain,
    mobileChatOpen,
    setMobileChatOpen,
    apiFetch,
    toast,
    setBalanceLocal,
    setAuthModalOpen,
    setInspectUsername,
    subscribeWs,
    subscribeSocket,
  } = useApp();

  const [room, setRoom] = useState<'en' | 'de' | 'tr'>('en');
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const [tipAmt, setTipAmt] = useState('5000');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [messages, setMessages] = useState<any[]>([]);
  const [onlineByRoom, setOnlineByRoom] = useState<Record<string, number>>({ en: 18, de: 5, tr: 3 });
  const [input, setInput] = useState('');
  const [replyTo, setReplyTo] = useState<{ username: string; content: string } | null>(null);
  const [scrollPaused, setScrollPaused] = useState(false);
  const [now, setNow] = useState(Date.now());
  const msgContainerRef = useRef<HTMLDivElement | null>(null);
  const msgEndRef = useRef<HTMLDivElement | null>(null);

  // Anti-Bot Verification Challenge state for joining Tip Rain
  const [rainCaptchaOpen, setRainCaptchaOpen] = useState(false);
  const [rainChallenge, setRainChallenge] = useState<any>(null);
  const [rainCaptchaLoading, setRainCaptchaLoading] = useState(false);
  const [rainCaptchaSubmitting, setRainCaptchaSubmitting] = useState(false);
  const [rainCaptchaError, setRainCaptchaError] = useState<string | null>(null);
  const [rainCaptchaShake, setRainCaptchaShake] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (socketConnected && socket) {
      socket.emit('chat:join', room);
    }
  }, [room, socket, socketConnected]);

  useEffect(() => {
    apiFetch(`/api/chat/${room}`)
      .then((d) => {
        setMessages(d.messages || []);
        if (d.online) setOnlineByRoom(d.online);
        setScrollPaused(false);
      })
      .catch(() => {});
  }, [room, apiFetch]);

  useEffect(() => {
    const u1 = subscribeWs('chat:message', (p) => {
      if (p.room === 'all' || p.room === room) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === p.message?.id)) return prev;
          return [...prev.slice(-79), p.message];
        });
      }
    });
    const u2 = subscribeWs('chat:delete', (p) => {
      if (p.room === room) {
        setMessages((prev) => prev.filter((m) => m.id !== p.id));
      }
    });
    const u3 = subscribeSocket('battlecard:update', (card: any) => {
      if (!card?.id) return;
      setMessages((prev) =>
        prev.map((m) => (m.type === 'battlecard' && m.battleCard?.id === card.id ? { ...m, battleCard: card } : m))
      );
    });
    return () => {
      u1();
      u2();
      u3();
    };
  }, [room, subscribeWs, subscribeSocket]);

  useEffect(() => {
    if (!scrollPaused) {
      msgEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, scrollPaused]);

  function handleMessagesScroll() {
    const el = msgContainerRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setScrollPaused(distFromBottom > 60);
  }

  function resumeScroll() {
    setScrollPaused(false);
    msgEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  const currentRoomObj = ROOMS.find((r) => r.id === room) || ROOMS[0];

  async function sendChat(e?: React.FormEvent) {
    e?.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    const text = input.trim();
    if (!text) return;
    setInput('');
    setEmojiOpen(false);
    try {
      const d = await apiFetch(`/api/chat/${room}`, {
        method: 'POST',
        body: JSON.stringify({ content: text, replyTo }),
      });
      if (typeof d.balance === 'number') setBalanceLocal(d.balance);
      setReplyTo(null);
      setScrollPaused(false);
      playSound('click', 0.35);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function handleTipRain() {
    if (!user) return setAuthModalOpen(true);
    try {
      const d = await apiFetch('/api/rain/tip', {
        method: 'POST',
        body: JSON.stringify({ amount: Number(tipAmt) }),
      });
      setBalanceLocal(d.balance);
      setTipOpen(false);
      toast(`Tipped ${formatGems(Number(tipAmt))} Gems to Rain!`, 'success');
      playSound('deposit', 0.6);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function loadRainChallenge(preferredMode?: 'items' | 'math') {
    if (!user) return setAuthModalOpen(true);
    setRainCaptchaLoading(true);
    setRainCaptchaError(null);
    try {
      const d = await apiFetch('/api/rain/challenge', {
        method: 'POST',
        body: JSON.stringify(preferredMode ? { mode: preferredMode } : {}),
      });
      setRainChallenge(d);
      setRainCaptchaOpen(true);
    } catch (err: any) {
      toast(err.message, 'error');
      setRainCaptchaOpen(false);
    } finally {
      setRainCaptchaLoading(false);
    }
  }

  async function handleJoinRain() {
    if (!user) return setAuthModalOpen(true);
    playSound('click', 0.4);
    await loadRainChallenge();
  }

  async function submitRainAnswer(token: string) {
    if (!rainChallenge || rainCaptchaSubmitting) return;
    setRainCaptchaSubmitting(true);
    setRainCaptchaError(null);
    try {
      await apiFetch('/api/rain/join', {
        method: 'POST',
        body: JSON.stringify({ challengeId: rainChallenge.challengeId, answer: token }),
      });
      setRainCaptchaOpen(false);
      setRainChallenge(null);
      toast('Human verified! Joined the active Tip Rain — payout arrives when the timer ends.', 'success');
      playSound('win', 0.65);
    } catch (err: any) {
      const msg = err?.message || 'Verification failed.';
      setRainCaptchaError(msg);
      setRainCaptchaShake(true);
      window.setTimeout(() => setRainCaptchaShake(false), 450);
      playSound('lose', 0.35);
      // Refresh challenge automatically if expired or out of attempts
      if (/expired|too many|fresh|new challenge/i.test(msg)) {
        window.setTimeout(() => {
          loadRainChallenge();
        }, 700);
      } else {
        setRainChallenge((prev: any) =>
          prev ? { ...prev, attemptsLeft: Math.max(1, (prev.attemptsLeft || 3) - 1) } : prev
        );
      }
    } finally {
      setRainCaptchaSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/api/chat/${room}/${id}`, { method: 'DELETE' });
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  const rainLeft = Math.max(0, (rain.endsAt || now) - now);
  const activeClaimLeft = rain.activeClaim ? Math.max(0, rain.activeClaim.expiresAt - now) : 0;
  const alreadyJoinedRain = user && rain.claimers?.includes(user.id);

  return (
    <aside className={`sb-container ${mobileChatOpen ? 'open' : ''}`}>
      {/* Top Logo + Active Rain Claim Overlay */}
      <div className="sb-top">
        <div
          className="sb-logo"
          onClick={() => {
            navigate('/');
            setMobileChatOpen(false);
          }}
        >
          <HugoEmblem3D size={94} />
          <BrandWordmark size="sidebar" />
        </div>

        {rain.activeClaim && (
          <div className="sb-rain-active fadein">
            <HugoEmblem3D size={38} interactive={false} />
            <p>
              {rain.activeClaim.host} <span className="gold">HOSTED A RAIN</span>
            </p>
            <div className="sb-rain-backing">
              <img className="sb-fancycoin" src="/assets/icons/fancycoin.png" alt="" height={54} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
                <img src="/assets/icons/timer.svg" height={16} alt="" />
                <span>{formatCountdown(activeClaimLeft)}</span>
              </div>
              <div className="sb-rain-amt-box">
                <img src="/assets/icons/fancycoin.png" height={18} alt="" />
                <span>{formatGems(rain.activeClaim.amount)}</span>
              </div>
            </div>
            <button
              className="bevel-gold"
              style={{ width: '100%', height: 26, fontSize: 11 }}
              disabled={Boolean(alreadyJoinedRain)}
              onClick={handleJoinRain}
            >
              {alreadyJoinedRain ? `JOINED (${rain.claimers.length} IN RAIN)` : 'JOIN RAIN'}
            </button>
          </div>
        )}
      </div>

      {/* Controls: Room Selector, Rules, Online Count, Tip Rain */}
      <div className="sb-options">
        <div className="sb-chatrooms">
          <button
            className="sb-chats-btn bevel"
            onClick={() => {
              setRoomsOpen((v) => !v);
              setRulesOpen(false);
              setTipOpen(false);
            }}
          >
            <img src={currentRoomObj.flag} width={22} alt="" />
            <span className="sb-chat-name">{currentRoomObj.label}</span>
            <svg
              width="8"
              height="6"
              viewBox="0 0 7 5"
              fill="none"
              style={{ transform: roomsOpen ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }}
            >
              <path
                d="M3.5 0.99C3.63 0.99 3.75 1.04 3.85 1.14L6.86 4.16C7.05 4.35 7.05 4.66 6.86 4.85C6.67 5.04 6.5 4.99 6.16 4.99H1C0.5 4.99 0.34 5.04 0.14 4.85C-0.05 4.66 -0.05 4.35 0.14 4.16L3.15 1.14C3.25 1.04 3.37 0.99 3.5 0.99Z"
                fill="#9489DB"
              />
            </svg>
          </button>

          {roomsOpen && (
            <div className="sb-dropdown">
              <div className="sb-rooms-box">
                {ROOMS.map((r) => (
                  <div
                    key={r.id}
                    className="sb-room"
                    onClick={() => {
                      setRoom(r.id as 'en' | 'de' | 'tr');
                      setRoomsOpen(false);
                    }}
                  >
                    <img src={r.flag} width={22} alt="" />
                    <span>{r.label}</span>
                    <span className="sb-room-online">
                      <span
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: 2,
                          background: '#59E878',
                          boxShadow: '0 0 4px #59E878',
                        }}
                      />
                      {r.id === 'en' ? onlineCount : onlineByRoom[r.id] || 4}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="sb-split">
          <div className="sb-rules-wrap">
            <button
              className="bevel sb-rules-btn"
              onClick={() => {
                setRulesOpen((v) => !v);
                setRoomsOpen(false);
                setTipOpen(false);
              }}
            >
              <svg width="14" height="12" viewBox="0 0 14 12" fill="#9489DB">
                <path d="M12.13 8.4H11.26V1.78C11.26 0.8 10.42 0 9.38 0H1.78C0.65 0.13 -0.09 1 0.01 1.99C0.11 2.82 0.8 3.49 1.68 3.58H1.88V10.22C1.9 11.2 2.74 12 3.76 12H12.13C13.16 12 14 11.2 14 10.22C14.02 9.2 13.16 8.4 12.13 8.4Z" />
              </svg>
              <span>RULES</span>
            </button>
            {rulesOpen && (
              <div className="sb-rules-panel">
                {CHAT_RULES.map((rule, idx) => (
                  <div className="sb-rule-item" key={idx}>
                    <span className="sb-rule-num">{idx + 1}</span>
                    <span>{rule}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="sb-online-box" title="Players Online">
            <span className="sb-green-dot" />
            <span>{onlineCount}</span>
          </div>
        </div>

        <div className="sb-tip-rain">
          <img src="/assets/icons/coin.png" alt="" width={19} height={19} />
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatGems(rain.pool)}</span>
          <button
            className="bevel-gold sb-tip-btn"
            onClick={() => {
              setTipOpen((v) => !v);
              setRoomsOpen(false);
              setRulesOpen(false);
            }}
          >
            TIP RAIN
          </button>

          {tipOpen && (
            <div className="sb-tip-dropdown">
              <div style={{ display: 'flex', alignItems: 'center', fontSize: 12 }}>
                <span>ENTER TIP AMOUNT</span>
                <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5, color: '#fff' }}>
                  <img src="/assets/icons/timer.svg" height={12} alt="" />
                  {formatCountdown(rainLeft)}
                </span>
              </div>
              <div className="sb-tip-input">
                <img src="/assets/icons/coin.png" height={16} alt="" />
                <input
                  type="number"
                  min={1000}
                  value={tipAmt}
                  onChange={(e) => setTipAmt(e.target.value)}
                  placeholder="5000"
                />
              </div>
              <button className="bevel-gold" style={{ height: 28, fontSize: 12 }} onClick={handleTipRain}>
                TIP
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Live Chat Messages */}
      <div className="sb-chat">
        <div className="sb-messages" ref={msgContainerRef} onScroll={handleMessagesScroll}>
          <div className="sb-pusher" />
          {messages.map((m) => {
            if (m.type === 'rainend') {
              return (
                <div className="sb-rain-card" key={m.id}>
                  <div className="sb-swords" />
                  <p className="sb-rain-card-title">
                    <img src="/assets/icons/coin.png" height={16} width={16} alt="" />
                    RAIN HAS ENDED
                  </p>
                  <p className="sb-rain-card-info">
                    <span className="gold">{m.claimers}</span> users successfully claimed the rain
                  </p>
                  <div className="sb-rain-card-footer">
                    <div className="sb-rain-card-pill">
                      <img className="sb-pill-coin" src="/assets/icons/fancycoin.png" alt="" height={38} />
                      <span>{formatGems(m.amount)}</span>
                    </div>
                  </div>
                </div>
              );
            }

            if (m.type === 'raintip') {
              return (
                <div className="sb-rain-card" key={m.id}>
                  <div className="sb-swords" />
                  <p className="sb-rain-card-title">
                    <img src="/assets/icons/coin.png" height={16} width={16} alt="" />
                    RAIN HAS BEEN TIPPED
                  </p>
                  <p className="sb-rain-card-info">
                    {m.username} <span style={{ opacity: 0.65, fontWeight: 500 }}>tipped the rain</span>
                  </p>
                  <div className="sb-rain-card-footer">
                    <div className="sb-rain-card-pill">
                      <img className="sb-pill-coin" src="/assets/icons/fancycoin.png" alt="" height={38} />
                      <span>{formatGems(m.amount)}</span>
                    </div>
                  </div>
                </div>
              );
            }

            if (m.type === 'tip') {
              return (
                <div className="sb-tip-card" key={m.id}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, fontWeight: 800, color: '#59E878' }}>
                    <span>PLAYER TIP</span>
                    <span style={{ color: 'rgba(173,163,239,0.7)' }}>{formatTimeShort(m.createdAt)}</span>
                  </div>
                  <p style={{ fontSize: 12, color: '#fff', fontWeight: 700, lineHeight: 1.4 }}>
                    <span className="gold" style={{ cursor: 'pointer' }} onClick={() => setInspectUsername(m.username)}>
                      {m.username}
                    </span>{' '}
                    tipped{' '}
                    <span className="green" style={{ cursor: 'pointer' }} onClick={() => setInspectUsername(m.recipient)}>
                      {m.recipient}
                    </span>
                  </p>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'rgba(0,0,0,0.28)', borderRadius: 4, padding: '4px 8px', alignSelf: 'flex-start', fontSize: 12, fontWeight: 800 }}>
                    <img src="/assets/icons/coin.png" height={14} alt="" />
                    <span className="gold">{formatGems(m.amount)}</span>
                  </div>
                </div>
              );
            }

            const bc = m.type === 'battlecard' ? m.battleCard : null;
            const bcFilled = bc ? (bc.seats || []).filter((s: any) => Boolean(s.username)).length : 0;
            const bcTotal = bc ? (bc.seats || []).length : 0;

            const isAnonMsg = Boolean(m.anon || m.username === 'Anonymous');
            return (
              <div className={`sb-msg-wrap ${isAnonMsg ? '' : m.role || ''}`} key={m.id}>
                <div
                  className="sb-msg-user"
                  style={{ cursor: isAnonMsg ? 'default' : 'pointer' }}
                  onClick={() => !isAnonMsg && setInspectUsername(m.username)}
                >
                  <Avatar username={m.username} xp={m.xp} anon={isAnonMsg} size={26} />
                  <span className="sb-msg-username">{m.username}</span>
                  <LevelBadge xp={m.xp} />
                  {!isAnonMsg && m.role && m.role !== 'USER' && <span className={`sb-msg-role ${m.role}`}>{m.role}</span>}
                  <span className="sb-msg-time">{formatTimeShort(m.createdAt)}</span>
                </div>
                <div className="sb-msg-body">
                  {m.replyTo && (
                    <div className="sb-msg-reply-ref">
                      @{m.replyTo.username}: {m.replyTo.content}
                    </div>
                  )}
                  <span>{m.content}</span>

                  {bc && (
                    <div className="sb-battle-card">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 3, background: '#363266', color: '#fff' }}>
                          {bc.mode}
                        </span>
                        {bc.crazy && (
                          <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 3, background: 'rgba(255,81,65,0.2)', color: '#FF5141' }}>
                            CRAZY
                          </span>
                        )}
                        {bc.gamemode === 'group' && (
                          <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 3, background: 'rgba(89,232,120,0.18)', color: '#59E878' }}>
                            GROUP
                          </span>
                        )}
                        {bc.funding > 0 && (
                          <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 3, background: 'rgba(252,163,30,0.2)', color: '#FCA31E' }}>
                            -{bc.funding}%
                          </span>
                        )}
                        <span
                          style={{
                            marginLeft: 'auto',
                            fontSize: 10,
                            fontWeight: 800,
                            color: bc.status === 'waiting' ? '#59E878' : bc.status === 'live' ? '#FCA31E' : '#8A82C0',
                            textTransform: 'uppercase',
                          }}
                        >
                          {bc.status === 'live' ? `R${bc.currentRound}/${bc.totalRounds}` : bc.status}
                        </span>
                      </div>

                      <div className="sb-battle-card-cases">
                        {(bc.casesPreview || []).map((c: any, idx: number) => (
                          <img key={idx} src={c.img} alt={c.name} title={c.name} />
                        ))}
                        {bc.totalRounds > 4 && (
                          <span style={{ fontSize: 10, fontWeight: 800, color: '#ADA3EF' }}>+{bc.totalRounds - 4}</span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 800, color: '#fff' }}>
                          <img src="/assets/icons/coin.png" height={13} alt="" />
                          <span>{formatGems(bc.joinCost ?? bc.totalCost)}</span>
                          <span style={{ fontSize: 10, color: '#ADA3EF', marginLeft: 4 }}>
                            {bcFilled}/{bcTotal}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={bc.status === 'waiting' ? 'bevel-gold' : 'bevel-purple'}
                          style={{ height: 24, padding: '0 10px', fontSize: 10 }}
                          onClick={() => {
                            navigate(`/battle/${bc.id}`);
                            setMobileChatOpen(false);
                          }}
                        >
                          {bc.status === 'waiting' ? 'JOIN' : 'WATCH'}
                        </button>
                      </div>
                    </div>
                  )}

                  <span className="sb-msg-actions">
                    <img
                      src="/assets/icons/send.svg"
                      height={14}
                      width={14}
                      alt="Reply"
                      style={{ transform: 'scaleX(-1)', cursor: 'pointer' }}
                      onClick={() => setReplyTo({ username: m.username, content: m.content })}
                    />
                    {user?.role === 'OWNER' && (
                      <img
                        src="/assets/icons/trash.svg"
                        height={14}
                        width={14}
                        alt="Delete"
                        style={{ cursor: 'pointer' }}
                        onClick={() => handleDelete(m.id)}
                      />
                    )}
                  </span>
                </div>
              </div>
            );
          })}
          <div ref={msgEndRef} />
        </div>

        {scrollPaused && (
          <button type="button" className="sb-scroll-paused fadein" onClick={resumeScroll}>
            <span>↓ Chat paused due to scroll · Resume</span>
          </button>
        )}

        {replyTo && (
          <div className="sb-reply-bar">
            <span>Replying to @{replyTo.username}</span>
            <button
              onClick={() => setReplyTo(null)}
              style={{ background: 'none', border: 'none', color: '#FCA31E', cursor: 'pointer', fontWeight: 700 }}
            >
              ✕
            </button>
          </div>
        )}

        <form className="sb-send-box" onSubmit={sendChat}>
          <input
            className="sb-send-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Chat with HugoGambling players..."
            maxLength={260}
          />
          <button
            type="button"
            className="sb-emoji-btn"
            onClick={() => setEmojiOpen((v) => !v)}
            aria-label="Emotes"
          >
            <img src="/assets/icons/emojis.png" height={18} alt="" />
          </button>
          <button type="submit" className="sb-send-btn bevel" aria-label="Send">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="#7771C5">
              <path d="M6.35 2.85C2.83 3.03 0 5.95 0 9.52V12L0.89 9.93C1.94 7.83 4.03 6.48 6.35 6.36V9.2L11.99 4.59L6.35 0V2.85Z" />
            </svg>
          </button>

          {emojiOpen && (
            <div className="sb-emoji-popover">
              {EMOTES.map((em) => (
                <button
                  type="button"
                  key={em}
                  className="sb-emoji-item"
                  onClick={() => {
                    setInput((prev) => prev + em);
                    setEmojiOpen(false);
                  }}
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </form>
      </div>

      {/* Anti-Bot Verification Modal for Joining Tip Rain */}
      {rainCaptchaOpen &&
        rain.activeClaim &&
        createPortal(
          <div className="hr-modal-backdrop" onClick={() => !rainCaptchaSubmitting && setRainCaptchaOpen(false)}>
            <div
              className={`rc-box ${rainCaptchaShake ? 'shake' : ''}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="rc-header">
                <div className="rc-header-left">
                  <span className="rc-shield" aria-hidden="true">🛡️</span>
                  <div>
                    <h3>ANTI-BOT VERIFICATION</h3>
                    <p>Prove you&apos;re human to enter the Tip Rain</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="hr-modal-close"
                  onClick={() => setRainCaptchaOpen(false)}
                >
                  X
                </button>
              </div>

              <div className="rc-rain-strip">
                <span>
                  {rain.activeClaim.host} <strong className="gold">TIP RAIN</strong>
                </span>
                <span className="rc-rain-pot">
                  <img src="/assets/icons/coin.png" width={14} height={14} alt="" />
                  {formatGems(rain.activeClaim.amount)} Gems
                </span>
              </div>

              <div className="rc-body">
                {rainCaptchaLoading || !rainChallenge ? (
                  <div className="rc-loading">Generating anti-bot challenge...</div>
                ) : rainChallenge.mode === 'items' ? (
                  <>
                    <div className="rc-prompt">
                      Select the <span className="gold">{rainChallenge.targetLabel}</span>
                    </div>
                    <div className="rc-options-grid items">
                      {(rainChallenge.options || []).map((opt: any) => (
                        <button
                          key={opt.token}
                          type="button"
                          className="rc-item-btn"
                          disabled={rainCaptchaSubmitting}
                          onClick={() => submitRainAnswer(opt.token)}
                        >
                          <img src={opt.img} alt="Verification option" draggable={false} />
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rc-prompt">Solve the equation below:</div>
                    {rainChallenge.svgDataUrl && (
                      <div className="rc-math-canvas">
                        <img src={rainChallenge.svgDataUrl} alt="Math verification" draggable={false} />
                      </div>
                    )}
                    <div className="rc-options-grid math">
                      {(rainChallenge.options || []).map((opt: any) => (
                        <button
                          key={opt.token}
                          type="button"
                          className="bevel rc-math-btn"
                          disabled={rainCaptchaSubmitting}
                          onClick={() => submitRainAnswer(opt.token)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {rainCaptchaError && <div className="rc-error">{rainCaptchaError}</div>}
              </div>

              <div className="rc-footer">
                <span className="rc-meta">
                  {rainChallenge
                    ? `${Math.max(0, Math.ceil((rainChallenge.expiresAt - now) / 1000))}s · ${rainChallenge.attemptsLeft ?? 3} tries left`
                    : 'Secure verification'}
                </span>
                <div className="rc-footer-btns">
                  <button
                    type="button"
                    className="bevel"
                    style={{ height: 28, padding: '0 10px', fontSize: 11, fontWeight: 700 }}
                    disabled={rainCaptchaLoading || rainCaptchaSubmitting}
                    onClick={() =>
                      loadRainChallenge(rainChallenge?.mode === 'items' ? 'math' : 'items')
                    }
                  >
                    {rainChallenge?.mode === 'items' ? 'MATH PUZZLE' : 'ITEM PUZZLE'}
                  </button>
                  <button
                    type="button"
                    className="bevel-light"
                    style={{ height: 28, padding: '0 10px', fontSize: 11, fontWeight: 700 }}
                    disabled={rainCaptchaLoading || rainCaptchaSubmitting}
                    onClick={() => loadRainChallenge(rainChallenge?.mode)}
                  >
                    NEW
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </aside>
  );
};
