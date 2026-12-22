import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { HugoEmblem3D } from '../components/HugoBrand';

export const OwnerVaultPage: React.FC = () => {
  const { secretPath } = useParams<{ secretPath: string }>();
  const navigate = useNavigate();
  const { user, refreshBootstrap, toast } = useApp();

  const [password, setPassword] = useState('');
  const [masterKey, setMasterKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!secretPath || !/^[a-f0-9]{32}$/.test(secretPath) || notFound) {
    return (
      <div
        className="fadein"
        style={{
          maxWidth: 460,
          margin: '90px auto',
          padding: '38px 28px',
          borderRadius: 14,
          background: 'rgba(38, 33, 71, 0.85)',
          border: '1px solid #3E3771',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
        }}
      >
        <span style={{ fontSize: 48, fontWeight: 900, color: '#FCA31E', lineHeight: 1 }}>404</span>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#fff' }}>Not Found</h1>
        <p style={{ margin: 0, fontSize: 13, color: '#ADA3EF', lineHeight: 1.5 }}>
          The page you are looking for does not exist.
        </p>
        <Link to="/" className="bevel-gold" style={{ height: 38, padding: '0 22px', fontSize: 12, display: 'inline-flex', alignItems: 'center', marginTop: 6 }}>
          RETURN HOME
        </Link>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!secretPath || busy) return;
    if (!password.trim() || !masterKey.trim()) {
      setErrorMsg('Both credentials are required.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/vault/${encodeURIComponent(secretPath)}/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password,
          masterKey: masterKey.trim(),
        }),
      });

      if (res.status === 404) {
        setPassword('');
        setMasterKey('');
        setNotFound(true);
        return;
      }

      const data = await res.json().catch(() => ({}));

      if (res.status === 429) {
        setErrorMsg(data.message || 'Too many failed attempts. Try again later.');
        return;
      }

      if (!res.ok) {
        setErrorMsg('Authentication failed.');
        return;
      }

      setPassword('');
      setMasterKey('');
      await refreshBootstrap();
      toast('Owner Vault authenticated.', 'success');
      navigate('/admin', { replace: true });
    } catch {
      setErrorMsg('Request failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fadein"
      style={{
        maxWidth: 460,
        width: '100%',
        margin: '72px auto',
        padding: '32px 28px',
        borderRadius: 14,
        background: 'linear-gradient(180deg, #27224B 0%, #1B1736 100%)',
        border: '1px solid #443C7E',
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
        display: 'flex',
        flexDirection: 'column',
        gap: 20,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
        <HugoEmblem3D size={58} interactive={false} />
        <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, letterSpacing: '0.04em' }}>
          HUGOGAMBLING <span className="gold">VAULT</span>
        </h1>
        <p style={{ margin: 0, fontSize: 12, color: '#ADA3EF' }}>
          Restricted cryptographic access · Dual-factor authentication
        </p>
      </div>

      {user?.role === 'OWNER' ? (
        <div
          style={{
            padding: 16,
            borderRadius: 8,
            background: 'rgba(89, 232, 120, 0.12)',
            border: '1px solid rgba(89, 232, 120, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
            textAlign: 'center',
          }}
        >
          <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#59E878' }}>
            Active Owner session detected ({user.username}).
          </p>
          <button
            type="button"
            className="bevel-gold"
            style={{ height: 38, padding: '0 24px', fontSize: 12 }}
            onClick={() => navigate('/admin')}
          >
            OPEN ADMIN PANEL
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} autoComplete="off">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label
              htmlFor="vault-password"
              style={{ fontSize: 11, fontWeight: 800, color: '#ADA3EF', letterSpacing: '0.06em' }}
            >
              MASTER PASSWORD
            </label>
            <input
              id="vault-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter master password"
              autoComplete="current-password"
              required
              disabled={busy}
              style={{
                height: 44,
                borderRadius: 6,
                border: '1px solid #423B78',
                background: '#14102B',
                color: '#fff',
                padding: '0 14px',
                fontFamily: 'Geogrotesque Wide, sans-serif',
                fontSize: 14,
                fontWeight: 700,
                outline: 'none',
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label
              htmlFor="vault-master-key"
              style={{ fontSize: 11, fontWeight: 800, color: '#ADA3EF', letterSpacing: '0.06em' }}
            >
              256-BIT MASTER KEY
            </label>
            <input
              id="vault-master-key"
              type="password"
              value={masterKey}
              onChange={(e) => setMasterKey(e.target.value)}
              placeholder="Enter 256-bit hex master key"
              autoComplete="off"
              spellCheck={false}
              required
              disabled={busy}
              style={{
                height: 44,
                borderRadius: 6,
                border: '1px solid #423B78',
                background: '#14102B',
                color: '#fff',
                padding: '0 14px',
                fontFamily: 'Consolas, monospace',
                fontSize: 13,
                fontWeight: 700,
                outline: 'none',
              }}
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 6,
                background: 'rgba(226, 86, 77, 0.16)',
                border: '1px solid rgba(226, 86, 77, 0.45)',
                color: '#FF7E75',
                fontSize: 12,
                fontWeight: 700,
                textAlign: 'center',
              }}
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            className="bevel-gold"
            disabled={busy}
            style={{ height: 42, fontSize: 13, marginTop: 6 }}
          >
            {busy ? 'VERIFYING...' : 'UNLOCK VAULT'}
          </button>
        </form>
      )}
    </div>
  );
};

export default OwnerVaultPage;
