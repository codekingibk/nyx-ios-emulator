import { useRef } from 'react';
import { AppIcon, BUILTIN_META, Icon } from '../render';
import { cx } from '../lib/util';
import { goHome, openApp } from '../os/os';
import { useOS } from '../os/store';

export function AppSwitcher() {
  const recents = useOS((s) => s.recents);
  const currentApp = useOS((s) => s.currentApp);
  const customApps = useOS((s) => s.customApps);
  const drag = useRef<{ id: string; y: number; dy: number } | null>(null);

  const ordered = currentApp ? [currentApp, ...recents.filter((r) => r !== currentApp)] : recents;
  const valid = ordered.filter((id) => BUILTIN_META[id] || customApps[id]);

  const onBgPointerDown = (e: React.PointerEvent) => {
    if (!(e.target as HTMLElement).closest('.switcher-card')) goHome();
  };

  return (
    <div className="switcher" data-testid="app-switcher" onPointerDown={onBgPointerDown}>
      {valid.length === 0 ? (
        <div className="switcher-empty">
          <Icon name="grid" size={40} />
          <div>No recent apps</div>
          <button type="button" className="pill-btn pill-accent" onClick={goHome}>
            Go Home
          </button>
        </div>
      ) : (
        <div className="switcher-row">
          {valid.map((id) => {
            const meta = BUILTIN_META[id];
            const ca = customApps[id];
            const name = meta?.name || ca?.name || id;
            const accent = meta?.accent || ca?.accent || '#636366';
            const accent2 = meta?.accent2 || '#1c1c1e';
            return (
              <div
                key={id}
                className={cx('switcher-card', currentApp === id && 'current')}
                data-app-id={id}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('.switcher-kill')) return;
                  drag.current = { id, y: e.clientY, dy: 0 };
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!drag.current || drag.current.id !== id) return;
                  drag.current.dy = e.clientY - drag.current.y;
                  e.currentTarget.style.transform = drag.current.dy < 0 ? `translateY(${drag.current.dy}px)` : '';
                }}
                onPointerUp={(e) => {
                  const d = drag.current;
                  drag.current = null;
                  e.currentTarget.style.transform = '';
                  if (d && d.dy < -70) {
                    useOS.getState().killApp(id);
                  }
                }}
                onClick={() => {
                  if (drag.current) return;
                  openApp(id);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && openApp(id)}
              >
                <div className="switcher-card-head">
                  <button
                    type="button"
                    className="switcher-kill"
                    aria-label={`Close ${name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      useOS.getState().killApp(id);
                    }}
                  >
                    <Icon name="x" size={13} strokeWidth={2.6} />
                  </button>
                  <AppIcon id={id} size={26} radius={7} />
                  <span className="switcher-card-name">{name}</span>
                </div>
                <div className="switcher-preview" style={{ background: `linear-gradient(160deg, ${accent}33 0%, ${accent2}66 100%)` }}>
                  <AppIcon id={id} size={74} />
                  <span className="switcher-preview-name">{name}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="switcher-hint">Swipe up on a card to close it · tap a card to open</div>
    </div>
  );
}
