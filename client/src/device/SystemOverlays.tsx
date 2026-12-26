import { useEffect, useRef, useState } from 'react';
import { AppIcon, BUILTIN_META, Icon } from '../render';
import { getModel } from '../lib/devices';
import { cx } from '../lib/util';
import { bootDevice, goHome, openSwitcher, restartDevice, shutdownDevice, uninstallApp, wakeDevice } from '../os/os';
import { useOS } from '../os/store';

// ---------------------------------------------------------------------------
// Home indicator + bottom edge gesture strip
// ---------------------------------------------------------------------------

export function HomeIndicator() {
  const model = useOS((s) => s.model);
  const m = getModel(model);
  const drag = useRef<{ y: number; t: number } | null>(null);
  if (m.cutout === 'home') return null;

  const finish = (clientY: number) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dy = clientY - d.y;
    const s = useOS.getState();
    if (dy < -28) {
      // Swipe up from bottom edge
      if (s.switcherOpen) {
        s.goHome();
      } else if (s.currentApp) {
        s.goHome();
      } else {
        openSwitcher();
      }
    } else if (Math.abs(dy) < 10) {
      // Tap
      if (s.currentApp) s.goHome();
      else if (s.switcherOpen) s.goHome();
    }
  };

  return (
    <>
      <div
        className="bottom-edge"
        data-testid="home-gesture"
        onPointerDown={(e) => {
          drag.current = { y: e.clientY, t: Date.now() };
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        }}
        onPointerUp={(e) => finish(e.clientY)}
        onPointerCancel={() => (drag.current = null)}
      />
      <div className="home-indicator" aria-hidden="true" />
    </>
  );
}

// ---------------------------------------------------------------------------
// Sheets: app context menu, confirm alert, power menu
// ---------------------------------------------------------------------------

export function SheetLayer() {
  const sheet = useOS((s) => s.sheet);
  const customApps = useOS((s) => s.customApps);
  if (!sheet) return null;
  const close = () => useOS.getState().setSheet(null);

  if (sheet.kind === 'context') {
    const id = sheet.appId;
    const meta = BUILTIN_META[id];
    const ca = customApps[id];
    const name = meta?.name || ca?.name || id;
    const isCustom = !meta && !!ca;
    return (
      <div
        className="sheet-backdrop"
        data-testid="context-menu"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="ctx-card" role="menu" aria-label={`${name} options`}>
          <div className="ctx-head">
            <AppIcon id={id} size={44} />
            <div>
              <div className="ctx-name">{name}</div>
              <div className="ctx-sub">{meta ? 'Built-in app' : `${ca?.developer || 'Unknown developer'} · v${ca?.version || '1.0.0'}`}</div>
            </div>
          </div>
          {isCustom ? (
            <button
              type="button"
              className="ctx-item danger"
              role="menuitem"
              onClick={() => {
                useOS.getState().setSheet({
                  kind: 'confirm',
                  title: `Delete “${name}”?`,
                  message: 'Deleting this app will also remove its data and documents from this iPhone.',
                  confirmLabel: 'Delete App',
                  destructive: true,
                  onConfirm: () => {
                    void uninstallApp(id).then(() => useOS.getState().pushToast(`${name} deleted`, 'success'));
                  },
                });
              }}
            >
              <Icon name="trash" size={18} /> Delete App
            </button>
          ) : (
            <button
              type="button"
              className="ctx-item"
              role="menuitem"
              onClick={() => {
                useOS.getState().removeFromHome(id);
                close();
                useOS.getState().pushToast('Removed from Home Screen · restore in Settings › General', 'info');
              }}
            >
              <Icon name="minus" size={18} /> Remove from Home Screen
            </button>
          )}
          <button type="button" className="ctx-item ctx-cancel" onClick={close}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (sheet.kind === 'confirm') {
    return (
      <div
        className="sheet-backdrop center"
        data-testid="confirm-sheet"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="alert-box" role="alertdialog" aria-label={sheet.title}>
          <div className="alert-title">{sheet.title}</div>
          {sheet.message && <div className="alert-message">{sheet.message}</div>}
          <div className="alert-actions">
            <button type="button" className="alert-btn" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className={cx('alert-btn', sheet.destructive ? 'danger' : 'strong')}
              onClick={() => {
                const fn = sheet.onConfirm;
                close();
                fn();
              }}
            >
              {sheet.confirmLabel}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Power menu
  return (
    <div
      className="sheet-backdrop center"
      data-testid="power-sheet"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="alert-box" role="alertdialog" aria-label="Power options">
        <div className="alert-title">Power</div>
        <div className="alert-message">Restart or power off this iPhone.</div>
        <div className="power-actions">
          <button
            type="button"
            className="alert-btn strong"
            onClick={() => {
              close();
              restartDevice();
            }}
          >
            Restart
          </button>
          <button
            type="button"
            className="alert-btn danger"
            onClick={() => {
              close();
              shutdownDevice();
            }}
          >
            Power Off
          </button>
          <button type="button" className="alert-btn" onClick={close}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

function ToastItem({ id, text, kind }: { id: string; text: string; kind?: string }) {
  useEffect(() => {
    const t = setTimeout(() => useOS.getState().dismissToast(id), 2800);
    return () => clearTimeout(t);
  }, [id]);
  return (
    <div className={cx('toast', kind === 'error' && 'toast-error', kind === 'success' && 'toast-success')} role="status">
      {text}
    </div>
  );
}

export function Toasts() {
  const toasts = useOS((s) => s.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <ToastItem key={t.id} id={t.id} text={t.text} kind={t.kind} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Brightness dim (simulated) & screen-off overlay
// ---------------------------------------------------------------------------

export function BrightnessDim() {
  const brightness = useOS((s) => s.settings.brightness);
  const screenOn = useOS((s) => s.screenOn);
  if (!screenOn) return null;
  const dim = Math.max(0, Math.min(0.5, (1 - brightness) * 0.55 - 0.05));
  return <div className="brightness-dim" style={{ opacity: dim }} aria-hidden="true" />;
}

export function ScreenOff() {
  const poweredOff = useOS((s) => s.poweredOff);
  const [taps, setTaps] = useState(0);
  if (poweredOff) {
    return (
      <div className="screen-off powered-off" data-testid="powered-off">
        <button
          type="button"
          className="powered-off-hit"
          aria-label="Power on"
          onClick={() => bootDevice()}
          onPointerDown={() => setTaps((n) => n + 1)}
        >
          <span className="powered-off-icon">
            <Icon name="power" size={34} />
          </span>
          <span className="powered-off-title">iPhone is powered off</span>
          <span className="powered-off-sub">Tap anywhere or press the side button to power on{taps > 2 ? ' ·' : ''}</span>
        </button>
      </div>
    );
  }
  return (
    <div className="screen-off" data-testid="screen-off">
      <button type="button" className="screen-off-hit" aria-label="Wake screen" onClick={() => wakeDevice()}>
        <span className="screen-off-hint">Tap to wake · or press the side button</span>
      </button>
    </div>
  );
}

/** Used by the physical Home button on iPhone SE-style models. */
export function useHomeButtonHandler() {
  const last = useRef(0);
  return () => {
    const now = Date.now();
    const s = useOS.getState();
    if (s.locked) return;
    if (now - last.current < 280) {
      last.current = 0;
      // Double click: app switcher
      openSwitcher();
      return;
    }
    last.current = now;
    if (s.currentApp) setTimeout(() => { if (last.current && Date.now() - last.current >= 200 && useOS.getState().currentApp) goHome(); }, 290);
    else if (s.switcherOpen) goHome();
    setTimeout(() => {
      if (last.current === now) last.current = 0;
    }, 320);
  };
}
