import { Icon } from '../render';
import { formatError, signOut } from '../os/os';
import { retryBootstrap } from '../os/Sync';
import { useOS } from '../os/store';

export function BootScreen() {
  const progress = useOS((s) => s.bootProgress);
  const model = useOS((s) => s.model);
  return (
    <div className="boot-screen" data-model={model}>
      <div className="boot-center">
        <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true" className="boot-logo">
          <defs>
            <linearGradient id="bootG" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#b7a8ff" />
              <stop offset="0.55" stopColor="#6e5bff" />
              <stop offset="1" stopColor="#0a84ff" />
            </linearGradient>
          </defs>
          <circle cx="36" cy="36" r="30" fill="none" stroke="url(#bootG)" strokeWidth="4.5" strokeLinecap="round" strokeDasharray="142 46" transform="rotate(-50 36 36)" />
          <path d="M24 46V26l24 20V26" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="boot-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="boot-progress-fill" style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }} />
      </div>
    </div>
  );
}

/**
 * Shown while the client is waiting for the first successful bootstrap from the backend
 * (signing in, restoring device state and the virtual filesystem) before the device boots.
 */
export function ConnectingScreen() {
  const status = useOS((s) => s.sync.status);
  const error = useOS((s) => s.sync.error);
  const online = useOS((s) => s.online);
  const deviceName = useOS((s) => s.deviceName);
  const failed = status === 'error' || (status === 'offline' && !online) || status === 'offline';
  return (
    <div className="connecting-screen" data-testid="connecting-screen" data-status={status}>
      <div className="connecting-bg" aria-hidden="true" />
      <div className="connecting-center">
        <svg width="66" height="66" viewBox="0 0 72 72" aria-hidden="true" className="boot-logo">
          <defs>
            <linearGradient id="connG" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#b7a8ff" />
              <stop offset="0.55" stopColor="#6e5bff" />
              <stop offset="1" stopColor="#0a84ff" />
            </linearGradient>
          </defs>
          <circle cx="36" cy="36" r="30" fill="none" stroke="url(#connG)" strokeWidth="4.5" strokeLinecap="round" strokeDasharray="142 46" transform="rotate(-50 36 36)" className="connecting-ring" />
          <path d="M24 46V26l24 20V26" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div className="connecting-title">{failed ? 'Still trying to connect' : 'Connecting…'}</div>
        <div className="connecting-sub">
          {failed
            ? error || 'The server is unreachable right now. Your device will boot as soon as it responds.'
            : `Restoring ${deviceName} · state and files`}
        </div>
        {failed && (
          <div className="connecting-actions">
            <button type="button" className="login-btn" onClick={() => retryBootstrap()}>
              <Icon name="refresh" size={16} /> Retry now
            </button>
            <button
              type="button"
              className="connecting-signout"
              onClick={() => {
                void signOut();
              }}
            >
              Sign out
            </button>
          </div>
        )}
        {error && !failed && <div className="connecting-err">{formatError(error)}</div>}
      </div>
    </div>
  );
}
