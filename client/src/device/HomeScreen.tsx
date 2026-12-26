import { useMemo, useRef, useState } from 'react';
import { AppIcon, BUILTIN_META, Icon } from '../render';
import { haptic } from '../lib/util';
import { openApp } from '../os/os';
import { useOS } from '../os/store';

const PER_PAGE = 24;

export function HomeScreen() {
  const homeOrder = useOS((s) => s.homeOrder);
  const customApps = useOS((s) => s.customApps);
  const dockApps = useOS((s) => s.settings.dockApps);
  const [page, setPage] = useState(0);
  const gesture = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);
  const pagesRef = useRef<HTMLDivElement>(null);

  const valid = (id: string) => !!BUILTIN_META[id] || !!customApps[id];
  const gridApps = useMemo(() => homeOrder.filter(valid), [homeOrder, customApps]);
  const pages = useMemo(() => {
    const out: string[][] = [];
    for (let i = 0; i < gridApps.length; i += PER_PAGE) out.push(gridApps.slice(i, i + PER_PAGE));
    return out.length ? out : [[]];
  }, [gridApps]);
  const safePage = Math.min(page, pages.length - 1);
  const dock = dockApps.filter(valid);

  const startPress = (e: React.PointerEvent, id: string) => {
    longPressed.current = false;
    if (pressTimer.current) clearTimeout(pressTimer.current);
    const sx = e.clientX;
    const sy = e.clientY;
    pressTimer.current = setTimeout(() => {
      longPressed.current = true;
      if (useOS.getState().settings.haptics) haptic(12);
      useOS.getState().setSheet({ kind: 'context', appId: id });
    }, 520);
    const cancel = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10 && pressTimer.current) {
        clearTimeout(pressTimer.current);
        pressTimer.current = null;
      }
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', cancel);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (pressTimer.current && !longPressed.current) {
        clearTimeout(pressTimer.current);
        pressTimer.current = null;
      }
    };
    window.addEventListener('pointermove', cancel);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const onIconClick = (id: string) => {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    if (useOS.getState().settings.haptics) haptic(5);
    openApp(id);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.app-icon-btn, .home-search-pill')) return;
    gesture.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && safePage < pages.length - 1) setPage(safePage + 1);
      else if (dx > 0 && safePage > 0) setPage(safePage - 1);
      return;
    }
    if (dy > 46 && pages[safePage]?.length === 0) {
      useOS.setState({ spotlightOpen: true });
    }
  };

  return (
    <div className="home-screen" onPointerDown={onPointerDown} onPointerUp={onPointerUp} data-testid="home-screen">
      <div className="home-pages" ref={pagesRef}>
        <div className="home-grid">
          {pages[safePage].map((id) => (
            <button
              key={id}
              type="button"
              className="app-icon-btn"
              onPointerDown={(e) => startPress(e, id)}
              onClick={() => onIconClick(id)}
              onContextMenu={(e) => {
                e.preventDefault();
                useOS.getState().setSheet({ kind: 'context', appId: id });
              }}
              aria-label={BUILTIN_META[id]?.name || customApps[id]?.name || id}
              data-app-id={id}
            >
              <AppIcon id={id} size={60} className="home-icon" />
              <span className="app-icon-label">{BUILTIN_META[id]?.name || customApps[id]?.name || id}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="home-bottom">
        <div className="home-dots" aria-hidden="true">
          {pages.map((_, i) => (
            <span key={i} className={i === safePage ? 'active' : ''} />
          ))}
        </div>
        <button
          type="button"
          className="home-search-pill"
          onClick={() => useOS.setState({ spotlightOpen: true })}
          aria-label="Search"
        >
          <Icon name="search" size={14} strokeWidth={2.2} />
          <span>Search</span>
        </button>
        <div className="dock">
          {dock.map((id) => (
            <button
              key={id}
              type="button"
              className="app-icon-btn dock-icon-btn"
              onPointerDown={(e) => startPress(e, id)}
              onClick={() => onIconClick(id)}
              onContextMenu={(e) => {
                e.preventDefault();
                useOS.getState().setSheet({ kind: 'context', appId: id });
              }}
              aria-label={BUILTIN_META[id]?.name || customApps[id]?.name || id}
              data-app-id={id}
            >
              <AppIcon id={id} size={62} className="home-icon" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
