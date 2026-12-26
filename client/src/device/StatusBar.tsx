import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { LIGHT_STATUS_APPS } from '../lib/appBg';
import { getModel } from '../lib/devices';
import { cx, formatClock } from '../lib/util';
import { musicEngine } from '../os/musicEngine';
import { useOS } from '../os/store';

function SignalBars({ active }: { active: boolean }) {
  return (
    <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 4.6} y={9 - i * 2.6} width="3" height={3 + i * 2.6} rx="0.9" fill="currentColor" opacity={active ? 1 : 0.35} />
      ))}
    </svg>
  );
}

function WifiGlyph({ active }: { active: boolean }) {
  return (
    <svg width="17" height="12" viewBox="0 0 17 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" opacity={active ? 1 : 0.4}>
      <path d="M1.4 4.2a10.4 10.4 0 0 1 14.2 0" />
      <path d="M4 6.9a6.6 6.6 0 0 1 9 0" />
      <circle cx="8.5" cy="10" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

function BatteryGlyph({ level, charging }: { level: number; charging: boolean }) {
  const pct = Math.max(0, Math.min(100, level));
  const color = charging ? '#30d158' : pct <= 20 ? '#ff453a' : pct <= 40 ? '#ffd60a' : 'currentColor';
  const fillW = Math.max(2, (22 * pct) / 100);
  return (
    <span className="sb-battery">
      {charging && (
        <svg width="9" height="11" viewBox="0 0 10 12" aria-hidden="true" style={{ marginRight: 1 }}>
          <path d="M6.2 0.5L1.2 6.7h3.1L3 11.5l5.4-6.7H5.2z" fill="#30d158" />
        </svg>
      )}
      <svg width="27" height="13" viewBox="0 0 27 13" aria-hidden="true">
        <rect x="0.6" y="0.6" width="23" height="11.8" rx="3.4" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.1" />
        <rect x="2.1" y="2.1" width={fillW} height="8.8" rx="2.1" fill={color} />
        <path d="M25.1 4.2v4.6c1.1-.3 1.6-1 1.6-2.3s-.5-2-1.6-2.3z" fill="currentColor" fillOpacity="0.5" />
      </svg>
    </span>
  );
}

function IslandActivity() {
  const state = useSyncExternalStore(musicEngine.subscribe, musicEngine.getState, musicEngine.getState);
  if (!state.playing) return null;
  const t = state.tracks[state.index];
  return (
    <div className="island-activity" title={t.title}>
      <span className="island-cover" style={{ background: t.color }} />
      <span className="island-wave" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

export function StatusBar() {
  const model = useOS((s) => s.model);
  const locked = useOS((s) => s.locked);
  const currentApp = useOS((s) => s.currentApp);
  const switcherOpen = useOS((s) => s.switcherOpen);
  const ccOpen = useOS((s) => s.controlCentreOpen);
  const ncOpen = useOS((s) => s.notificationCentreOpen);
  const spotlightOpen = useOS((s) => s.spotlightOpen);
  const booting = useOS((s) => s.booting);
  const poweredOff = useOS((s) => s.poweredOff);
  const screenOn = useOS((s) => s.screenOn);
  const timeFormat = useOS((s) => s.settings.timeFormat);
  const battery = useOS((s) => s.batteryLevel);
  const charging = useOS((s) => s.settings.charging);
  const batterySaver = useOS((s) => s.settings.batterySaver);
  const wifi = useOS((s) => s.settings.wifi);
  const cellular = useOS((s) => s.settings.cellular);
  const airplane = useOS((s) => s.settings.airplane);
  const showPct = useOS((s) => s.settings.showBatteryPercent);
  const m = getModel(model);
  const start = useRef<{ x: number; y: number } | null>(null);

  // Tick the clock; cheap 1s interval while mounted.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== undefined && e.button !== 0) return;
    // Read the bar's box now: React nulls out `e.currentTarget` once this handler returns,
    // and the gesture is resolved later from the window-level pointerup listener.
    const bar = e.currentTarget.getBoundingClientRect();
    start.current = { x: e.clientX, y: e.clientY };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointerup', up);
      const s = start.current;
      start.current = null;
      if (!s) return;
      const state = useOS.getState();
      if (state.booting || state.poweredOff || !state.screenOn) return;
      const dx = ev.clientX - s.x;
      const dy = ev.clientY - s.y;
      if (dy > 24 && Math.abs(dx) < 90) {
        if (s.x - bar.left > bar.width * 0.55) {
          useOS.setState({ controlCentreOpen: true, notificationCentreOpen: false, spotlightOpen: false, switcherOpen: false, sheet: null });
        } else {
          useOS.setState({ notificationCentreOpen: true, controlCentreOpen: false, spotlightOpen: false, switcherOpen: false, sheet: null });
        }
      } else if (dy < -30) {
        if (state.currentApp && !state.locked) useOS.getState().goHome();
      } else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
        // Tap: scroll the foreground app to top.
        window.dispatchEvent(new CustomEvent('nyx:scrolltop'));
      }
    };
    window.addEventListener('pointerup', up);
  };

  const light = locked || !currentApp || switcherOpen || ccOpen || ncOpen || LIGHT_STATUS_APPS.has(currentApp);
  const timeText = formatClock(now, timeFormat === '24');

  if (booting || poweredOff || !screenOn) return null;

  return (
    <div
      className={cx('status-bar', light ? 'sb-light' : 'sb-dark', locked && 'sb-locked')}
      data-cutout={m.cutout}
      onPointerDown={onPointerDown}
    >
      <div className="sb-left">
        <span className="sb-time">{timeText}</span>
        {spotlightOpen && <span className="sb-hint">Search</span>}
      </div>
      <div className="sb-cutout" aria-hidden="true">
        {m.cutout === 'island' && (
          <div className="dynamic-island">
            <IslandActivity />
            <span className="island-cam" />
          </div>
        )}
        {m.cutout === 'notch' && <div className="notch" />}
      </div>
      <div className="sb-right">
        {airplane ? (
          <svg width="15" height="13" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3c.8 0 1.4.7 1.3 1.5L12.7 10l7.3 4v1.8l-7.4-1.9-.4 4.4 2.3 1.8V21L12 20l-2.5 1.2v-1l2.3-1.8-.4-4.4L4 16v-1.8l7.3-4-.6-5.5C10.6 3.7 11.2 3 12 3z" fill="currentColor" />
          </svg>
        ) : (
          <>
            <SignalBars active={cellular} />
            <WifiGlyph active={wifi} />
          </>
        )}
        {batterySaver && <span className="sb-saver">+</span>}
        {showPct && <span className="sb-pct">{Math.round(battery)}%</span>}
        <BatteryGlyph level={battery} charging={charging} />
      </div>
    </div>
  );
}
