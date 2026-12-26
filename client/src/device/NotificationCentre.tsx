import { useRef, useState } from 'react';
import { AppIcon, BUILTIN_META, Icon } from '../render';
import { formatClock, formatDateLong, timeAgo } from '../lib/util';
import { openApp } from '../os/os';
import { useOS } from '../os/store';

export function NotificationCentre() {
  const notifications = useOS((s) => s.notifications);
  const customApps = useOS((s) => s.customApps);
  const timeFormat = useOS((s) => s.settings.timeFormat);
  const [drag, setDrag] = useState(0);
  const startY = useRef<number | null>(null);
  const now = new Date();

  const close = () => useOS.setState({ notificationCentreOpen: false });

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.nc-card, button')) return;
    startY.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (startY.current === null) return;
    const dy = e.clientY - startY.current;
    if (dy < 0) setDrag(Math.max(-260, dy));
  };
  const onPointerUp = () => {
    if (startY.current === null) return;
    const dy = drag;
    startY.current = null;
    setDrag(0);
    if (dy < -60) close();
  };

  return (
    <div
      className="nc-overlay"
      data-testid="notification-centre"
      style={{ transform: `translateY(${Math.min(0, drag)}px)`, transition: drag === 0 ? 'transform .25s ease' : 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div className="nc-top">
        <div className="nc-date">{formatDateLong(now)}</div>
        <div className="nc-clock">{formatClock(now, timeFormat === '24')}</div>
      </div>
      <div className="nc-sheet">
        <div className="sheet-head">
          <span className="sheet-grip" />
          <span className="nc-heading">Notification Centre</span>
          <button type="button" className="sheet-close" onClick={close} aria-label="Close Notification Centre">
            <Icon name="x" size={16} strokeWidth={2.4} />
          </button>
        </div>
        {notifications.length === 0 ? (
          <div className="nc-empty">
            <Icon name="bell" size={34} strokeWidth={1.5} />
            <div>No Notifications</div>
          </div>
        ) : (
          <>
            <div className="nc-list">
              {notifications.map((n) => {
                const meta = BUILTIN_META[n.appId];
                const ca = customApps[n.appId];
                const name = meta?.name || ca?.name || n.appId;
                return (
                  <div
                    key={n.id}
                    className="nc-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      close();
                      if (BUILTIN_META[n.appId] || customApps[n.appId]) openApp(n.appId);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && (close(), openApp(n.appId))}
                  >
                    <AppIcon id={n.appId} size={38} />
                    <div className="nc-card-body">
                      <div className="nc-card-head">
                        <strong>{name}</strong>
                        <span>{timeAgo(n.time)}</span>
                      </div>
                      <div className="nc-card-title">{n.title}</div>
                      <div className="nc-card-text">{n.body}</div>
                    </div>
                    <button
                      type="button"
                      className="nc-card-clear"
                      aria-label="Clear notification"
                      onClick={(e) => {
                        e.stopPropagation();
                        useOS.getState().removeNotification(n.id);
                      }}
                    >
                      <Icon name="x" size={13} strokeWidth={2.4} />
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              className="nc-clear-all"
              onClick={() => useOS.getState().clearNotifications()}
            >
              Clear All
            </button>
          </>
        )}
      </div>
    </div>
  );
}
