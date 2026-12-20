import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { HugoEmblem3D } from '../components/HugoBrand';

function renderFormattedText(raw: string): React.ReactNode {
  const parts = String(raw || '').split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={idx} className="white">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} style={{ background: '#14102B', padding: '2px 5px', borderRadius: 4, color: '#FCA31E', fontSize: 12 }}>
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^https?:\/\//i.test(part)) {
      return (
        <a key={idx} href={part} target="_blank" rel="noreferrer" style={{ color: '#8F9BFF', textDecoration: 'underline' }}>
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const TranscriptPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const { apiFetch } = useApp();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    setError(null);
    apiFetch(`/api/transcripts/${encodeURIComponent(token)}`)
      .then(setData)
      .catch((e) => setError(e.message || 'Transcript not found.'));
  }, [token, apiFetch]);

  return (
    <div className="fadein" style={{ width: '100%', maxWidth: 860, padding: '28px 0', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <HugoEmblem3D size={38} interactive={false} />
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>
            SUPPORT <span className="gold">TRANSCRIPT</span>
          </h1>
        </div>
        <Link to="/" className="bevel" style={{ height: 34, padding: '0 14px', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>
          ← BACK TO HUGOGAMBLING
        </Link>
      </div>

      {error ? (
        <div style={{ padding: 28, borderRadius: 10, background: '#262147', border: '1px solid #E2564D', textAlign: 'center' }}>
          <p style={{ color: '#FF6B63', fontWeight: 700 }}>{error}</p>
        </div>
      ) : !data ? (
        <div style={{ padding: 28, borderRadius: 10, background: '#262147', textAlign: 'center', color: '#ADA3EF' }}>
          Loading support transcript…
        </div>
      ) : (
        <>
          {/* Ticket Metadata Card */}
          <div style={{ padding: 20, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{data.title || `Ticket ${data.token}`}</h2>
              <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 4, background: 'rgba(89,232,120,0.16)', color: '#59E878', textTransform: 'uppercase' }}>
                {data.kind || 'livechat'} · ARCHIVED
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
              <div style={{ background: '#1D183C', padding: '10px 12px', borderRadius: 6 }}>
                <p style={{ fontSize: 10, color: '#9F9AC8', fontWeight: 700 }}>TRANSCRIPT ID</p>
                <p style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 700, marginTop: 2 }}>{data.token}</p>
              </div>
              {Object.entries(data.info || {}).map(([k, v]) => (
                <div key={k} style={{ background: '#1D183C', padding: '10px 12px', borderRadius: 6 }}>
                  <p style={{ fontSize: 10, color: '#9F9AC8', fontWeight: 700, textTransform: 'uppercase' }}>{k}</p>
                  <p style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>{String(v)}</p>
                </div>
              ))}
              {data.savedAt && (
                <div style={{ background: '#1D183C', padding: '10px 12px', borderRadius: 6 }}>
                  <p style={{ fontSize: 10, color: '#9F9AC8', fontWeight: 700 }}>SAVED AT</p>
                  <p style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>{new Date(data.savedAt).toLocaleString()}</p>
                </div>
              )}
            </div>
          </div>

          {/* Messages Timeline */}
          <div style={{ padding: 20, borderRadius: 10, background: '#262147', border: '1px solid #3E3771', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 12, fontWeight: 800, color: '#ADA3EF' }}>
              CONVERSATION LOG ({(data.messages || []).length} MESSAGES)
            </p>
            {(data.messages || []).map((m: any) => {
              const isStaff = m.role === 'staff' || m.sender === 'staff';
              return (
                <div
                  key={m.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 8,
                    background: isStaff ? 'rgba(252,163,30,0.08)' : '#1D183C',
                    border: isStaff ? '1px solid rgba(252,163,30,0.35)' : '1px solid #352E64',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 13, color: isStaff ? '#FCA31E' : '#fff' }}>{m.author}</strong>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '1px 6px',
                        borderRadius: 3,
                        background: isStaff ? 'rgba(252,163,30,0.2)' : 'rgba(134,111,234,0.2)',
                        color: isStaff ? '#FCA31E' : '#B3A2FF',
                        textTransform: 'uppercase',
                      }}
                    >
                      {isStaff ? 'STAFF' : 'PLAYER'}
                    </span>
                    <span style={{ marginLeft: 'auto', fontSize: 11, color: '#8A82C0' }}>
                      {m.createdAt ? new Date(m.createdAt).toLocaleString() : ''}
                    </span>
                  </div>
                  <p style={{ fontSize: 13, color: '#DCD7FA', lineHeight: 1.5 }}>
                    {renderFormattedText(m.content || m.text || '')}
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
