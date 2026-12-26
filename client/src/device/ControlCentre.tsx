import { useRef, useSyncExternalStore } from 'react';
import { Icon } from '../render';
import { clamp, cx, formatClock } from '../lib/util';
import { musicEngine } from '../os/musicEngine';
import { lockDevice, openApp, requestPermission } from '../os/os';
import { resolveAppearance, useOS } from '../os/store';

function CcToggle({ icon, active, onClick, label, tint = '#0a84ff', sub, custom }: { icon?: string; active: boolean; onClick: () => void; label: string; tint?: string; sub?: string; custom?: React.ReactNode }) {
  return (
    <button
      type="button"
      className={cx('cc-toggle', active && 'active')}
      style={active ? { background: tint, color: '#fff' } : undefined}
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
    >
      {custom || (icon && <Icon name={icon} size={21} strokeWidth={2} />)}
      {sub && <span className="cc-toggle-sub">{sub}</span>}
    </button>
  );
}

function VSlider({ value, onChange, icon, label }: { value: number; onChange: (v: number) => void; icon: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const apply = (clientY: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    onChange(clamp(1 - (clientY - r.top) / r.height, 0.02, 1));
  };
  return (
    <div
      ref={ref}
      className="cc-slider"
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.stopPropagation();
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        apply(e.clientY);
      }}
      onPointerMove={(e) => {
        if (e.buttons > 0 || (e.currentTarget as HTMLElement).hasPointerCapture?.(e.pointerId)) apply(e.clientY);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') onChange(clamp(value + 0.05, 0.02, 1));
        if (e.key === 'ArrowDown') onChange(clamp(value - 0.05, 0.02, 1));
      }}
    >
      <div className="cc-slider-fill" style={{ height: `${Math.round(value * 100)}%` }} />
      <div className="cc-slider-icon">
        <Icon name={icon} size={20} />
      </div>
    </div>
  );
}

export function ControlCentre() {
  const s = useOS();
  const music = useSyncExternalStore(musicEngine.subscribe, musicEngine.getState, musicEngine.getState);
  const now = new Date();
  const close = () => useOS.setState({ controlCentreOpen: false });

  const set = (patch: Partial<typeof s.settings>) => {
    useOS.getState().patchSettings(patch);
    if (patch.volume !== undefined) musicEngine.refreshVolume();
  };

  const toggleAirplane = () => {
    const next = !s.settings.airplane;
    set({ airplane: next, ...(next ? { wifi: false, cellular: false, bluetooth: false } : { wifi: true, cellular: true, bluetooth: true }) });
  };
  const toggleWifi = () => {
    if (s.settings.airplane) set({ airplane: false, wifi: true, cellular: true });
    else set({ wifi: !s.settings.wifi });
  };
  const toggleCellular = () => {
    if (s.settings.airplane) set({ airplane: false, cellular: true, wifi: true });
    else set({ cellular: !s.settings.cellular });
  };
  const toggleBluetooth = () => {
    if (s.settings.airplane) set({ airplane: false, bluetooth: true });
    else set({ bluetooth: !s.settings.bluetooth });
  };
  const toggleDark = () => set({ appearance: resolveAppearance(s.settings.appearance) === 'dark' ? 'light' : 'dark' });

  const openQuick = async (app: 'clock' | 'calculator' | 'camera') => {
    if (app === 'camera') {
      const ok = await requestPermission('camera', 'camera', 'Camera', '');
      if (!ok) return;
    }
    close();
    openApp(app);
  };

  const track = music.tracks[music.index];

  return (
    <div
      className="cc-overlay"
      data-testid="control-centre"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="cc-sheet">
        <div className="sheet-head">
          <span className="sheet-grip" />
          <span className="sheet-time">{formatClock(now, s.settings.timeFormat === '24')}</span>
          <button type="button" className="sheet-close" onClick={close} aria-label="Close Control Centre">
            <Icon name="x" size={16} strokeWidth={2.4} />
          </button>
        </div>

        <div className="cc-top">
          <div className="cc-module cc-connectivity">
            <div className="cc-conn-grid">
              <CcToggle icon="airplane" active={s.settings.airplane} onClick={toggleAirplane} label="Airplane Mode" tint="#ff9f0a" />
              <CcToggle icon="cellular" active={s.settings.cellular && !s.settings.airplane} onClick={toggleCellular} label="Cellular Data" tint="#30d158" />
              <CcToggle icon="wifi" active={s.settings.wifi && !s.settings.airplane} onClick={toggleWifi} label="Wi-Fi" tint="#0a84ff" />
              <CcToggle icon="bluetooth" active={s.settings.bluetooth && !s.settings.airplane} onClick={toggleBluetooth} label="Bluetooth" tint="#0a84ff" />
            </div>
            <div className="cc-conn-meta">
              <span>{s.settings.airplane ? 'Airplane Mode' : s.settings.wifi ? s.settings.wifiName : s.settings.cellular ? 'Cellular' : 'No Network'}</span>
              <span>{s.settings.airplane ? 'Off' : s.settings.cellular ? '5G' : '—'}</span>
            </div>
          </div>

          <button
            type="button"
            className="cc-module cc-music"
            onClick={() => {
              close();
              openApp('music');
            }}
            aria-label="Open Music"
          >
            <div className="cc-music-art" style={{ background: `linear-gradient(150deg, ${track.color}, #141018)` }}>
              <Icon name="music" size={20} />
            </div>
            <div className="cc-music-info">
              <div className="cc-music-title">{track.title}</div>
              <div className="cc-music-artist">{track.artist}</div>
            </div>
            <div className="cc-music-controls">
              <span
                role="button"
                tabIndex={0}
                aria-label="Previous track"
                onClick={(e) => {
                  e.stopPropagation();
                  musicEngine.prev();
                }}
                onKeyDown={(e) => e.key === 'Enter' && musicEngine.prev()}
              >
                <Icon name="prev" size={20} />
              </span>
              <span
                role="button"
                tabIndex={0}
                aria-label={music.playing ? 'Pause' : 'Play'}
                onClick={(e) => {
                  e.stopPropagation();
                  musicEngine.toggle();
                }}
                onKeyDown={(e) => e.key === 'Enter' && musicEngine.toggle()}
              >
                <Icon name={music.playing ? 'pause' : 'play'} size={24} />
              </span>
              <span
                role="button"
                tabIndex={0}
                aria-label="Next track"
                onClick={(e) => {
                  e.stopPropagation();
                  musicEngine.next();
                }}
                onKeyDown={(e) => e.key === 'Enter' && musicEngine.next()}
              >
                <Icon name="next" size={20} />
              </span>
            </div>
            <div className="cc-music-progress">
              <span style={{ width: `${Math.round(music.progress * 100)}%` }} />
            </div>
          </button>
        </div>

        <div className="cc-mid">
          <div className="cc-module cc-slider-module">
            <VSlider value={s.settings.brightness} onChange={(v) => set({ brightness: v })} icon="sun" label="Brightness" />
          </div>
          <div className="cc-module cc-slider-module">
            <VSlider value={s.settings.volume} onChange={(v) => set({ volume: v })} icon={s.settings.volume < 0.05 ? 'mute' : 'volume'} label="Volume" />
          </div>
          <div className="cc-col">
            <CcToggle
              icon="moon"
              active={resolveAppearance(s.settings.appearance) === 'dark'}
              onClick={toggleDark}
              label="Dark Mode"
              tint="#5e5ce6"
            />
            <CcToggle icon="bell" active={!s.settings.silent} onClick={() => set({ silent: !s.settings.silent })} label={s.settings.silent ? 'Unmute' : 'Silence'} tint="#ff453a" />
            <CcToggle icon="battery" active={s.settings.batterySaver} onClick={() => set({ batterySaver: !s.settings.batterySaver })} label="Low Power Mode" tint="#ffd60a" />
            <CcToggle icon="lock" active={false} onClick={() => { close(); lockDevice(); }} label="Lock Screen" tint="#636366" />
          </div>
        </div>

        <div className="cc-bottom">
          <div className="cc-quick-row">
            <CcToggle icon="flashlight" active={false} onClick={() => useOS.getState().pushToast('Flashlight is not available in the simulator', 'info')} label="Flashlight" tint="#636366" />
            <CcToggle icon="timer" active={false} onClick={() => void openQuick('clock')} label="Timer" tint="#636366" />
            <CcToggle icon="camera" active={false} onClick={() => void openQuick('camera')} label="Camera" tint="#636366" />
            <CcToggle icon="calculator" active={false} onClick={() => { close(); openApp('calculator'); }} label="Calculator" tint="#636366" custom={<span style={{ fontWeight: 700, fontSize: 15 }}>±</span>} />
          </div>
          <div className="cc-status-line">
            <span>
              {s.settings.batterySaver ? 'Low Power Mode' : s.settings.charging ? 'Charging' : 'Battery'} · {s.batteryLevel}%
            </span>
            <button type="button" className="cc-power-btn" aria-label="Power options" onClick={() => useOS.getState().setSheet({ kind: 'power', mode: 'shutdown' })}>
              <Icon name="power" size={17} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
