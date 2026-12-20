import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { formatTimeShort } from '../utils/format';

export const SupportWidget: React.FC = () => {
  const { user, supportOpen, setSupportOpen, apiFetch } = useApp();
  const [thread, setThread] = useState<{ status: string; transcriptToken?: string | null; messages: any[] }>({
    status: 'open',
    transcriptToken: null,
    messages: [],
  });
  const [text, setText] = useState('');
  const [guestName, setGuestName] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!supportOpen) return;
    apiFetch('/api/support/thread')
      .then((d) => setThread(d))
      .catch(() => {});
  }, [supportOpen, apiFetch]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread.messages.length, supportOpen]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const msg = text.trim();
    setText('');
    try {
      const d = await apiFetch('/api/support/send', {
        method: 'POST',
        body: JSON.stringify({ text: msg, guestName }),
      });
      setThread(d);
    } catch {
      // ignore
    }
  }

  async function handleEnd() {
    try {
      const d = await apiFetch('/api/support/end', { method: 'POST' });
      setThread(d);
    } catch {
      // ignore
    }
  }

  if (!supportOpen) {
    return (
      <button className="sup-launcher" aria-label="Open live support" onClick={() => setSupportOpen(true)}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="white" />
        </svg>
      </button>
    );
  }

  return (
    <div className="sup-panel fadein">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '14px 16px',
          background: 'rgba(64,57,118,0.7)',
          borderBottom: '1px solid rgba(134,111,234,0.2)',
        }}
      >
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#59E878', boxShadow: '0 0 8px #59E878' }} />
        <div style={{ flex: 1 }}>
          <p style={{ fontSize: 14, fontWeight: 800 }}>HugoGambling Support</p>
          <p style={{ fontSize: 11, color: '#9189D3', fontWeight: 600 }}>Minecraft SMP Help Desk · Online</p>
        </div>
        {thread.status === 'open' && (
          <button
            onClick={handleEnd}
            style={{
              background: '#4A4581',
              border: 'none',
              borderRadius: 3,
              color: '#ADA3EF',
              fontSize: 10,
              fontWeight: 700,
              padding: '6px 8px',
              cursor: 'pointer',
            }}
          >
            END CHAT
          </button>
        )}
        <button
          onClick={() => setSupportOpen(false)}
          style={{ background: 'none', border: 'none', color: '#ADA3EF', fontSize: 16, cursor: 'pointer', fontWeight: 700 }}
        >
          ✕
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {thread.messages.map((m) => (
          <div
            key={m.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignSelf: m.sender === 'user' ? 'flex-end' : 'flex-start',
              alignItems: m.sender === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '84%',
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 700, color: '#FCA31E', marginBottom: 3 }}>{m.author}</span>
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 10,
                fontSize: 13,
                lineHeight: 1.4,
                background: m.sender === 'user' ? 'radial-gradient(60% 60% at 50% 50%, #937EEC 0%, #6653B8 100%)' : '#3F3B77',
                border: '1px solid rgba(134,111,234,0.28)',
              }}
            >
              {m.text}
            </div>
            <span style={{ fontSize: 10, color: '#6E66B0', marginTop: 2 }}>{formatTimeShort(m.createdAt)}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {thread.status === 'ended' ? (
        <div style={{ padding: 16, textAlign: 'center', borderTop: '1px solid rgba(134,111,234,0.2)', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
          <p style={{ color: '#9189D3', fontSize: 12 }}>This chat has ended &amp; your transcript was saved.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {thread.transcriptToken && (
              <Link
                to={`/transcript/${thread.transcriptToken}`}
                className="bevel-purple"
                style={{ padding: '7px 14px', fontSize: 11, display: 'inline-flex', alignItems: 'center' }}
                onClick={() => setSupportOpen(false)}
              >
                VIEW TRANSCRIPT
              </Link>
            )}
            <button
              className="bevel-gold"
              style={{ padding: '8px 16px', fontSize: 11 }}
              onClick={() => setThread((t) => ({ ...t, status: 'open' }))}
            >
              START NEW CHAT
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSend}
          style={{
            padding: 12,
            borderTop: '1px solid rgba(134,111,234,0.2)',
            background: 'rgba(29,24,62,0.5)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {!user && (
            <input
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="Your Minecraft name (optional)"
              style={{
                borderRadius: 6,
                border: '1px solid #3F3B77',
                background: '#1D183E',
                color: '#fff',
                padding: '8px 10px',
                fontSize: 12,
              }}
            />
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Type your message..."
              style={{
                flex: 1,
                borderRadius: 6,
                border: '1px solid #3F3B77',
                background: '#1D183E',
                color: '#fff',
                padding: '10px 12px',
                fontSize: 13,
                outline: 'none',
              }}
            />
            <button type="submit" className="bevel-gold" style={{ width: 42, height: 40 }}>
              ➤
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
