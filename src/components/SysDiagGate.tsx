import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';

export const STEALTH_TRIGGER_EVENT = 'hg:sys:diag';

/**
 * Zero-DOM-footprint stealth verification gate.
 * Renders strictly null until summoned by the secret key chord (Ctrl+Alt+Shift+H)
 * or 5 rapid taps on the static HUGOSMP tagline.
 * Holds ZERO hardcoded secrets — all 3 cryptographic factors are verified server-side.
 */
export const SysDiagGate: React.FC = () => {
  const navigate = useNavigate();
  const { user, refreshBootstrap, toast } = useApp();

  const [open, setOpen] = useState(false);
  const [splitMode, setSplitMode] = useState(false);
  const [bundle, setBundle] = useState('');
  const [partA, setPartA] = useState('');
  const [partB, setPartB] = useState('');
  const [partC, setPartC] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const mainInputRef = useRef<HTMLInputElement | null>(null);
  const userRoleRef = useRef(user?.role);
  userRoleRef.current = user?.role;

  const resetForm = () => {
    setBundle('');
    setPartA('');
    setPartB('');
    setPartC('');
    setStatusNote(null);
    setBusy(false);
  };

  const triggerGate = () => {
    if (userRoleRef.current === 'OWNER') {
      setOpen(false);
      navigate('/admin');
      return;
    }
    resetForm();
    setOpen(true);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.shiftKey && (e.key === 'H' || e.key === 'h' || e.code === 'KeyH')) {
        e.preventDefault();
        e.stopPropagation();
        triggerGate();
        return;
      }
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    const onCustomTrigger = () => {
      triggerGate();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener(STEALTH_TRIGGER_EVENT, onCustomTrigger);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener(STEALTH_TRIGGER_EVENT, onCustomTrigger);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => mainInputRef.current?.focus(), 40);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open, splitMode]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;

    let f1 = '';
    let f2 = '';
    let f3 = '';

    if (splitMode) {
      f1 = partA.trim();
      f2 = partB;
      f3 = partC.trim();
    } else {
      const raw = bundle.trim();
      const firstColon = raw.indexOf(':');
      const lastColon = raw.lastIndexOf(':');
      if (firstColon > 0 && lastColon > firstColon + 1) {
        f1 = raw.slice(0, firstColon).trim();
        f2 = raw.slice(firstColon + 1, lastColon);
        f3 = raw.slice(lastColon + 1).trim();
      }
    }

    if (!f1 || !f2 || !f3) {
      setStatusNote('Invalid format.');
      return;
    }

    setBusy(true);
    setStatusNote(null);
    try {
      const res = await fetch(`/api/vault/${encodeURIComponent(f1)}/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: f2, masterKey: f3 }),
      });

      if (res.status === 429) {
        resetForm();
        setStatusNote('Locked (too many attempts).');
        return;
      }

      if (!res.ok) {
        setBundle('');
        setPartB('');
        setStatusNote('Denied.');
        return;
      }

      resetForm();
      setOpen(false);
      await refreshBootstrap();
      toast('Session verified.', 'success');
      navigate('/admin', { replace: true });
    } catch {
      setStatusNote('Request failed.');
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      onClick={() => {
        resetForm();
        setOpen(false);
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(10, 8, 22, 0.78)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        autoComplete="off"
        style={{
          width: '100%',
          maxWidth: 380,
          padding: '22px 20px',
          borderRadius: 12,
          background: 'linear-gradient(180deg, #211c42 0%, #161230 100%)',
          border: '1px solid #3f3874',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              fontFamily: 'Consolas, monospace',
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: '0.16em',
              color: '#8f86cc',
            }}
          >
            SYS // VERIFY
          </span>
          <button
            type="button"
            onClick={() => {
              setSplitMode((v) => !v);
              setStatusNote(null);
            }}
            style={{
              background: 'transparent',
              border: '1px solid #3c356f',
              borderRadius: 5,
              color: '#9e96d8',
              fontSize: 10,
              fontWeight: 800,
              padding: '3px 7px',
              cursor: 'pointer',
            }}
          >
            {splitMode ? '1-LINE' : '3-PART'}
          </button>
        </div>

        {!splitMode ? (
          <input
            ref={mainInputRef}
            type="password"
            value={bundle}
            onChange={(e) => setBundle(e.target.value)}
            placeholder="••••••••••••••••••••••••••••"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            style={{
              height: 42,
              borderRadius: 7,
              border: '1px solid #443c7a',
              background: '#110e26',
              color: '#fff',
              padding: '0 12px',
              fontFamily: 'Consolas, monospace',
              fontSize: 13,
              outline: 'none',
            }}
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input
              ref={mainInputRef}
              type="password"
              value={partA}
              onChange={(e) => setPartA(e.target.value)}
              placeholder="Part 1"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              style={{
                height: 38,
                borderRadius: 7,
                border: '1px solid #443c7a',
                background: '#110e26',
                color: '#fff',
                padding: '0 12px',
                fontFamily: 'Consolas, monospace',
                fontSize: 12,
                outline: 'none',
              }}
            />
            <input
              type="password"
              value={partB}
              onChange={(e) => setPartB(e.target.value)}
              placeholder="Part 2"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              style={{
                height: 38,
                borderRadius: 7,
                border: '1px solid #443c7a',
                background: '#110e26',
                color: '#fff',
                padding: '0 12px',
                fontFamily: 'Consolas, monospace',
                fontSize: 12,
                outline: 'none',
              }}
            />
            <input
              type="password"
              value={partC}
              onChange={(e) => setPartC(e.target.value)}
              placeholder="Part 3"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              style={{
                height: 38,
                borderRadius: 7,
                border: '1px solid #443c7a',
                background: '#110e26',
                color: '#fff',
                padding: '0 12px',
                fontFamily: 'Consolas, monospace',
                fontSize: 12,
                outline: 'none',
              }}
            />
          </div>
        )}

        {statusNote && (
          <div
            style={{
              fontFamily: 'Consolas, monospace',
              fontSize: 11,
              fontWeight: 700,
              color: '#ff7e75',
              textAlign: 'center',
            }}
          >
            {statusNote}
          </div>
        )}

        <button
          type="submit"
          className="bevel-gold"
          disabled={busy}
          style={{ height: 38, fontSize: 12, fontWeight: 900, letterSpacing: '0.1em' }}
        >
          {busy ? '...' : '→'}
        </button>
      </form>
    </div>,
    document.body
  );
};

export default SysDiagGate;
