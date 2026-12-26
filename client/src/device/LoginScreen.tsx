import { useState, type FormEvent } from 'react';
import { Icon } from '../render';
import { formatError } from '../os/os';
import { login } from '../os/Sync';
import { useOS } from '../os/store';

export function BrandMark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden="true">
      <defs>
        <linearGradient id="brandG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#b7a8ff" />
          <stop offset="0.55" stopColor="#6e5bff" />
          <stop offset="1" stopColor="#0a84ff" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="68" height="68" rx="19" fill="#12121c" stroke="url(#brandG)" strokeWidth="2.5" />
      <path d="M22 48V24l28 24V24" fill="none" stroke="url(#brandG)" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LoginScreen() {
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offline = useOS((s) => !s.online);
  const syncError = useOS((s) => s.sync.error);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (passcode.trim().length < 6) {
      setError('Enter your owner passcode (at least 6 characters).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(passcode.trim());
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-orbs" aria-hidden="true" />
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <BrandMark size={52} />
          <div>
            <div className="login-title">NyxOS</div>
            <div className="login-sub">Virtual iPhone · owner sign-in</div>
          </div>
        </div>
        <p className="login-copy">
          This is a private device. Sign in with the owner passcode to boot your virtual iPhone. Your apps, files, photos and settings stay tied to this account and sync to your own backend.
        </p>
        <label className="login-field">
          <span className="login-label">Owner passcode</span>
          <div className="login-input-wrap">
            <Icon name="key" size={17} />
            <input
              type="password"
              name="passcode"
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter passcode"
              autoComplete="current-password"
              autoFocus
              spellCheck={false}
              aria-label="Owner passcode"
              data-testid="passcode-input"
              disabled={busy}
            />
          </div>
        </label>
        {(error || syncError) && (
          <div className="login-error" role="alert" data-testid="login-error">
            <Icon name="warning" size={16} />
            <span>{error || syncError}</span>
          </div>
        )}
        {offline && !error && (
          <div className="login-offline">
            <Icon name="cloud" size={15} /> You appear to be offline. Connect to the internet and try again.
          </div>
        )}
        <button type="submit" className="login-btn" disabled={busy} data-testid="login-submit">
          {busy ? <span className="spinner spinner-light" /> : <Icon name="lock" size={17} />}
          {busy ? 'Signing in…' : 'Unlock & Sign In'}
        </button>
        <div className="login-foot">
          <span>Single-owner access · sessions expire after 30 days</span>
          <a href="/privacy" onClick={(e) => { e.preventDefault(); window.history.pushState({}, '', '/privacy'); window.dispatchEvent(new PopStateEvent('popstate')); }}>
            Privacy
          </a>
        </div>
      </form>
    </div>
  );
}
