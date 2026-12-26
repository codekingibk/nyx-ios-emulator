import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { AppIcon, Icon } from '../render';
import { api, type SessionInfo, type SystemStatus } from '../lib/api';
import { DEVICE_MODELS, OS_VERSION, PLATFORM_VERSION, getModel } from '../lib/devices';
import type { Appearance, PermissionName, PermissionState, SettingsState } from '../lib/types';
import { cx, downloadBlob, formatBytes, timeAgo } from '../lib/util';
import { WALLPAPERS, getWallpaper } from '../lib/wallpapers';
import { playTone } from '../os/AudioBus';
import {
  PERMISSION_LABELS,
  formatError,
  publishPackageBytes,
  resetAllPermissions,
  resetPermission,
  sideloadFile,
  signOut,
} from '../os/os';
import { getPackage } from '../os/pkgStore';
import { syncNow } from '../os/Sync';
import { FS_QUOTA_BYTES } from '../os/VFS';
import { BUILTIN_IDS, BUILTIN_NAMES, DEFAULT_HOME, defaultSettings, getPersistedSnapshot, useOS } from '../os/store';
import {
  AppRoot,
  Confirm,
  EmptyState,
  Group,
  LargeTitle,
  NavBar,
  PillButton,
  Row,
  Scroll,
  Segmented,
  Spinner,
  Toggle,
  useVfs,
} from './shared';

const BUILD_STAMP = '2026.12.26';

type Page =
  | 'root'
  | 'device'
  | 'general'
  | 'display'
  | 'wallpaper'
  | 'sound'
  | 'network'
  | 'battery'
  | 'notifications'
  | 'privacy'
  | 'security'
  | 'sessions'
  | 'sync'
  | 'developer';

const PAGE_TITLES: Record<Exclude<Page, 'root'>, string> = {
  device: 'Device',
  general: 'General',
  display: 'Display & Brightness',
  wallpaper: 'Wallpaper',
  sound: 'Sounds & Haptics',
  network: 'Network',
  battery: 'Battery',
  notifications: 'Notifications',
  privacy: 'Privacy & Security',
  security: 'Passcode',
  sessions: 'Sessions',
  sync: 'Sync & Storage',
  developer: 'Developer',
};

function toast(text: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  useOS.getState().pushToast(text, kind);
}

function patchSettings(patch: Partial<SettingsState>): void {
  useOS.getState().patchSettings(patch);
}

const APPEARANCE_OPTIONS: Array<{ value: Appearance; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto' },
];

const TEXT_SIZE_OPTIONS: Array<{ value: SettingsState['textSize']; label: string }> = [
  { value: 'small', label: 'Small' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
];

const AUTO_LOCK_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 1, label: '1 minute' },
  { value: 2, label: '2 minutes' },
  { value: 5, label: '5 minutes' },
  { value: 10, label: '10 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 0, label: 'Never' },
];

const PIN_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;

export default function Settings() {
  const [page, setPage] = useState<Page>('root');
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const s = useOS();

  if (page !== 'root') {
    return (
      <AppRoot>
        <NavBar onBack={() => setPage('root')} title={PAGE_TITLES[page]} />
        {page === 'device' && <DevicePage />}
        {page === 'general' && <GeneralPage />}
        {page === 'display' && <DisplayPage />}
        {page === 'wallpaper' && <WallpaperPage />}
        {page === 'sound' && <SoundPage />}
        {page === 'network' && <NetworkPage />}
        {page === 'battery' && <BatteryPage />}
        {page === 'notifications' && <NotificationsPage />}
        {page === 'privacy' && <PrivacyPage />}
        {page === 'security' && <SecurityPage />}
        {page === 'sessions' && <SessionsPage />}
        {page === 'sync' && <SyncPage />}
        {page === 'developer' && <DeveloperPage />}
      </AppRoot>
    );
  }

  const model = getModel(s.model);
  const settings = s.settings;
  const sync = s.sync;
  const syncTone =
    sync.status === 'synced'
      ? 'ok'
      : sync.status === 'syncing'
        ? 'busy'
        : sync.status === 'offline'
          ? 'warn'
          : sync.status === 'error' || sync.status === 'unauthenticated'
            ? 'err'
            : 'warn';
  const syncText =
    sync.status === 'synced'
      ? 'Synced'
      : sync.status === 'syncing'
        ? 'Syncing…'
        : sync.status === 'offline'
          ? 'Offline'
          : sync.status === 'error'
            ? 'Sync error'
            : sync.status === 'unauthenticated'
              ? 'Signed out'
              : 'Connecting…';
  const installedCount = Object.keys(s.customApps).length;
  const wallpaper = getWallpaper(settings.wallpaper);

  return (
    <AppRoot>
      <LargeTitle title="Settings" subtitle={`${s.deviceName} · ${model.name}`} />
      <Scroll className="settings-scroll">
        <div className="settings-account" data-testid="settings-account">
          <div className="settings-account-avatar">
            <Icon name="user" size={26} strokeWidth={1.7} />
          </div>
          <div className="settings-account-body">
            <div className="settings-account-name">Owner</div>
            <div className="settings-account-sub">
              {s.deviceName} · NyxOS 1.0 ({PLATFORM_VERSION})
            </div>
            <div className="settings-account-chips">
              <span className={cx('settings-sync-chip', `tone-${syncTone}`)}>
                <i />
                {syncText}
                {sync.status === 'synced' && sync.lastSyncAt ? ` · ${timeAgo(sync.lastSyncAt)}` : ''}
              </span>
              <span className="chip">
                {installedCount} {installedCount === 1 ? 'package' : 'packages'}
              </span>
            </div>
          </div>
        </div>

        <Group
          header="Connectivity"
          footer="Mirrors Control Centre: Airplane Mode turns off Wi-Fi, Cellular and Bluetooth, and switching any one of them back on also turns Airplane Mode off."
        >
          <Row
            icon="airplane"
            iconBg="#ff9f0a"
            label="Airplane Mode"
            right={
              <Toggle
                checked={settings.airplane}
                label="Airplane Mode"
                onChange={(v) => {
                  if (v) patchSettings({ airplane: true, wifi: false, cellular: false, bluetooth: false });
                  else patchSettings({ airplane: false, wifi: true, cellular: true, bluetooth: true });
                }}
              />
            }
          />
          <Row
            icon="wifi"
            iconBg="#0a84ff"
            label="Wi-Fi"
            value={settings.airplane || !settings.wifi ? 'Off' : settings.wifiName}
            onClick={() => setPage('network')}
            chevron
          />
          <Row
            icon="bluetooth"
            iconBg="#0a84ff"
            label="Bluetooth"
            value={settings.airplane || !settings.bluetooth ? 'Off' : 'On'}
            onClick={() => setPage('network')}
            chevron
          />
          <Row
            icon="cellular"
            iconBg="#30d158"
            label="Cellular"
            value={settings.airplane || !settings.cellular ? 'Off' : '5G'}
            onClick={() => setPage('network')}
            chevron
          />
        </Group>

        <Group header="Preferences">
          <Row icon="device" iconBg="#8e8e93" label="Device" value={model.name} onClick={() => setPage('device')} chevron />
          <Row icon="gear" iconBg="#8e8e93" label="General" value={OS_VERSION} onClick={() => setPage('general')} chevron />
          <Row icon="sun" iconBg="#0a84ff" label="Display & Brightness" onClick={() => setPage('display')} chevron />
          <Row icon="palette" iconBg="#5e5ce6" label="Wallpaper" value={wallpaper.name} onClick={() => setPage('wallpaper')} chevron />
          <Row icon="volume" iconBg="#ff375f" label="Sounds & Haptics" onClick={() => setPage('sound')} chevron />
          <Row icon="battery" iconBg="#30d158" label="Battery" value={`${s.batteryLevel}%`} onClick={() => setPage('battery')} chevron />
          <Row icon="bell" iconBg="#ff3b30" label="Notifications" onClick={() => setPage('notifications')} chevron />
          <Row icon="lock" iconBg="#0a84ff" label="Privacy & Security" onClick={() => setPage('privacy')} chevron />
          <Row
            icon="key"
            iconBg="#ff9f0a"
            label="Passcode"
            value={s.security.passcodeEnabled ? 'On' : 'Off'}
            onClick={() => setPage('security')}
            chevron
          />
        </Group>

        <Group
          header="System"
          footer="Everything you change in Settings is saved to your device state, synced to your private backend and restored when you sign in on another browser."
        >
          <Row icon="user" iconBg="#5e5ce6" label="Sessions" sub="Browsers signed in to this owner account" onClick={() => setPage('sessions')} chevron />
          <Row icon="sync" iconBg="#30d158" label="Sync & Storage" value={syncText} onClick={() => setPage('sync')} chevron />
          <Row icon="rocket" iconBg="#bf5af2" label="Developer" sub="Sideload and publish .nyxapp packages" onClick={() => setPage('developer')} chevron />
        </Group>

        <Group>
          <Row icon="power" iconBg="#ff453a" label="Sign Out" danger onClick={() => setConfirmSignOut(true)} />
        </Group>

        <div className="settings-foot">
          NyxOS 1.0 · Build {BUILD_STAMP} · {model.name} ({model.chip})
          <br />
          Account state, app data and files are stored on the NyxOS backend.
        </div>
      </Scroll>

      <Confirm
        open={confirmSignOut}
        title="Sign out of NyxOS?"
        message="This ends your session and clears the cached device state on this browser. Your synced state, apps and files stay on the backend and come back the next time you sign in."
        confirmLabel="Sign Out"
        destructive
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => void signOut()}
      />
    </AppRoot>
  );
}

// ===========================================================================
// Device
// ===========================================================================

function DevicePage() {
  const deviceName = useOS((s) => s.deviceName);
  const modelId = useOS((s) => s.model);
  const deviceId = useOS((s) => s.sync.deviceId);
  const [name, setName] = useState(deviceName);
  const [renaming, setRenaming] = useState(false);
  useEffect(() => setName(deviceName), [deviceName]);
  const model = getModel(modelId);
  const dirty = name.trim().length > 0 && name.trim() !== deviceName;

  const saveName = async () => {
    const next = name.trim().slice(0, 40);
    if (!next) {
      toast('Device name cannot be empty', 'error');
      return;
    }
    useOS.getState().patchPersisted({ deviceName: next });
    setName(next);
    toast(`Device renamed to ${next}`, 'success');
    if (deviceId) {
      setRenaming(true);
      try {
        await api.renameDevice(deviceId, { name: next });
      } catch {
        /* best-effort: local name is still synced through state */
      } finally {
        setRenaming(false);
      }
    }
  };

  const chooseModel = async (id: string) => {
    if (id === modelId) return;
    const next = getModel(id);
    useOS.getState().patchPersisted({ model: id });
    toast(`Device switched to ${next.name}`, 'success');
    if (deviceId) {
      setRenaming(true);
      try {
        await api.renameDevice(deviceId, { model: id });
      } catch {
        /* best-effort */
      } finally {
        setRenaming(false);
      }
    }
  };

  return (
    <Scroll className="settings-scroll">
      <Group
        header="Device Name"
        footer="Shown in the Studio caption, Spotlight, About and the backend device record. Up to 40 characters."
      >
        <div className="settings-field-row">
          <input
            className="form-input settings-name-input"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveName();
            }}
            placeholder="iPhone"
            aria-label="Device name"
            spellCheck={false}
            autoComplete="off"
          />
          <PillButton onClick={() => void saveName()} disabled={!dirty || renaming}>
            {renaming ? <Spinner size={14} /> : 'Save'}
          </PillButton>
        </div>
      </Group>

      <div className="group-header" style={{ paddingTop: 4 }}>
        Model
      </div>
      <div className="group" style={{ overflow: 'visible' }}>
        {DEVICE_MODELS.map((m) => {
          const active = m.id === modelId;
          return (
            <button
              key={m.id}
              type="button"
              className={cx('row row-btn settings-model-row', active && 'active')}
              onClick={() => void chooseModel(m.id)}
              aria-pressed={active}
              data-testid={`settings-model-${m.id}`}
            >
              <span className="row-icon" style={{ background: active ? 'var(--accent)' : 'var(--fill)' }}>
                <Icon name="device" size={15} />
              </span>
              <span className="row-body">
                <span className="row-label">{m.name}</span>
                <span className="row-sub">
                  {m.chip} · {m.width}×{m.height} pt ·{' '}
                  {m.cutout === 'island' ? 'Dynamic Island' : m.cutout === 'notch' ? 'Notch' : 'Home button'} · {m.year}
                </span>
              </span>
              {active && <Icon name="check" size={18} strokeWidth={2.4} className="settings-check" />}
            </button>
          );
        })}
      </div>
      <div className="settings-note">
        Switching the model changes the screen size, corner radius, cutout and reported chip. Your data, layout and open apps are kept.
        <br />
        Current: {model.name} · {model.width}×{model.height} pt · corner radius {model.radius} pt · {model.bezel} pt bezel.
      </div>
    </Scroll>
  );
}

// ===========================================================================
// General
// ===========================================================================

function GeneralPage() {
  const settings = useOS((s) => s.settings);
  const deviceName = useOS((s) => s.deviceName);
  const modelId = useOS((s) => s.model);
  const deviceId = useOS((s) => s.sync.deviceId);
  const model = getModel(modelId);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);

  const restoreHome = () => {
    const customIds = Object.keys(useOS.getState().customApps);
    useOS.getState().setHomeOrder([...DEFAULT_HOME, ...customIds.filter((id) => !DEFAULT_HOME.includes(id))]);
    toast('Home Screen layout restored', 'success');
  };

  return (
    <Scroll className="settings-scroll">
      <Group header="About">
        <Row label="Name" value={deviceName} />
        <Row label="NyxOS Version" value={OS_VERSION} />
        <Row label="Platform Version" value={PLATFORM_VERSION} />
        <Row label="Model Name" value={model.name} />
        <Row label="Chip" value={model.chip} />
        <Row label="Display" value={`${model.width} × ${model.height} pt`} />
        <Row label="Build" value={BUILD_STAMP} />
        <Row label="Sync Device ID" value={deviceId || 'Not connected'} sub={deviceId ? 'Server-side record that stores this device' : undefined} />
      </Group>

      <Group header="Date & Time" footer="24-Hour Time applies to the Lock Screen, status bar, Clock, Calendar, Mail and Weather.">
        <Row
          icon="clock"
          iconBg="#0a84ff"
          label="24-Hour Time"
          right={<Toggle checked={settings.timeFormat === '24'} onChange={(v) => patchSettings({ timeFormat: v ? '24' : '12' })} label="24-Hour Time" />}
        />
      </Group>

      <Group header="Auto-Lock" footer="Auto-Lock sleeps the screen after this much inactivity while the device is unlocked. Wake it with the side button and unlock again.">
        <div className="settings-field-row">
          <Icon name="lock" size={17} />
          <select
            className="form-input settings-select"
            value={settings.autoLockMinutes}
            onChange={(e) => patchSettings({ autoLockMinutes: Number(e.target.value) })}
            aria-label="Auto-Lock"
          >
            {AUTO_LOCK_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </Group>

      <Group header="Home Screen">
        <Row
          icon="grid"
          iconBg="#0a84ff"
          label="Restore Default Home Layout"
          sub="Puts built-in apps back in their original order and keeps installed packages at the end"
          onClick={restoreHome}
          chevron
        />
      </Group>

      <Group
        header="Software Update"
        footer={updateMsg ? undefined : 'NyxOS checks for updates on the server, not in this browser. This build is the current release.'}
      >
        <Row
          icon="download"
          iconBg="#30d158"
          label="Software Update"
          value={OS_VERSION}
          onClick={() => setUpdateMsg(`NyxOS 1.0 (Build ${BUILD_STAMP}) is the latest version available. This virtual device runs entirely in your browser — there is no firmware to download.`)}
          chevron
        />
      </Group>
      {updateMsg && (
        <div className="settings-inline-msg ok" role="status">
          <Icon name="check" size={15} />
          <span>{updateMsg}</span>
        </div>
      )}
    </Scroll>
  );
}

// ===========================================================================
// Display
// ===========================================================================

function DisplayPage() {
  const settings = useOS((s) => s.settings);
  return (
    <Scroll className="settings-scroll">
      <Group header="Appearance" footer="Auto follows your computer's light or dark preference and updates live when it changes.">
        <div className="settings-control-row">
          <Segmented value={settings.appearance} options={APPEARANCE_OPTIONS} onChange={(v) => patchSettings({ appearance: v })} />
        </div>
      </Group>

      <Group header="Text Size" footer="Scales text across built-in apps and sheets. Small also tightens spacing slightly; Large loosens it.">
        <div className="settings-control-row">
          <Segmented value={settings.textSize} options={TEXT_SIZE_OPTIONS} onChange={(v) => patchSettings({ textSize: v })} />
        </div>
      </Group>

      <Group header="Brightness" footer="Brightness darkens the screen between 30% and 100%. The Control Centre slider changes the same value.">
        <div className="settings-slider-row">
          <Icon name="sun" size={16} />
          <input
            type="range"
            className="ios-range"
            min={0.3}
            max={1}
            step={0.01}
            value={settings.brightness}
            onChange={(e) => patchSettings({ brightness: Number(e.target.value) })}
            aria-label="Brightness"
          />
          <span className="settings-slider-val">{Math.round(settings.brightness * 100)}%</span>
        </div>
      </Group>

      <Group>
        <Row
          icon="timer"
          iconBg="#5e5ce6"
          label="Reduce Motion"
          sub="Shortens animations and transitions across the OS"
          right={<Toggle checked={settings.reduceMotion} onChange={(v) => patchSettings({ reduceMotion: v })} label="Reduce Motion" />}
        />
        <Row
          icon="battery"
          iconBg="#30d158"
          label="Show Battery Percentage"
          sub="Shows the numeric percentage beside the battery in the status bar"
          right={
            <Toggle
              checked={settings.showBatteryPercent}
              onChange={(v) => patchSettings({ showBatteryPercent: v })}
              label="Show Battery Percentage"
            />
          }
        />
      </Group>
    </Scroll>
  );
}

// ===========================================================================
// Wallpaper
// ===========================================================================

function WallpaperPage() {
  const current = useOS((s) => s.settings.wallpaper);
  const modelId = useOS((s) => s.model);
  const model = getModel(modelId);
  const active = getWallpaper(current);
  return (
    <Scroll className="settings-scroll">
      <div className="settings-wall-grid">
        {WALLPAPERS.map((w) => {
          const on = w.id === current;
          return (
            <button
              key={w.id}
              type="button"
              className={cx('settings-wall-tile', on && 'active')}
              onClick={() => {
                if (on) return;
                patchSettings({ wallpaper: w.id });
                toast(`${w.name} wallpaper applied`, 'success');
              }}
              aria-pressed={on}
              data-testid={`settings-wallpaper-${w.id}`}
            >
              <span className="settings-wall-preview" style={{ background: w.css }}>
                <span className="settings-wall-island" />
                <span className="settings-wall-time">9:41</span>
              </span>
              <span className="settings-wall-name">
                {w.name}
                {on && <Icon name="check" size={14} strokeWidth={2.6} />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="settings-note">
        {active.name} is shown on the Lock Screen and Home Screen of your {model.name}. Wallpapers are CSS gradients generated locally — no images are
        downloaded.
      </div>
    </Scroll>
  );
}

// ===========================================================================
// Sounds & Haptics
// ===========================================================================

function SoundPage() {
  const settings = useOS((s) => s.settings);
  return (
    <Scroll className="settings-scroll">
      <Group header="Ringer and Alerts">
        <div className="settings-slider-row">
          <Icon name={settings.volume < 0.05 ? 'mute' : 'volume'} size={16} />
          <input
            type="range"
            className="ios-range"
            min={0}
            max={1}
            step={0.01}
            value={settings.volume}
            onChange={(e) => patchSettings({ volume: Number(e.target.value) })}
            aria-label="Volume"
          />
          <span className="settings-slider-val">{Math.round(settings.volume * 100)}%</span>
        </div>
        <Row
          icon="bell"
          iconBg="#ff375f"
          label="Test Chime"
          sub="Play the notification sound at the current volume"
          value="Play"
          onClick={() => playTone('chime', settings.silent ? 0.2 : settings.volume)}
        />
      </Group>

      <Group footer="Ring tones, chimes and key clicks are synthesised in your browser with WebAudio. Nothing is downloaded and the microphone is never used.">
        <Row
          icon="mute"
          iconBg="#ff9f0a"
          label="Silent Mode"
          sub="Mutes the ringer, chimes, keyboard and lock sounds; alarms stay audible at low volume"
          right={<Toggle checked={settings.silent} onChange={(v) => patchSettings({ silent: v })} label="Silent Mode" />}
        />
        <Row
          icon="device"
          iconBg="#5e5ce6"
          label="Haptics"
          sub="Vibrate on Home Screen long-press and icon taps where the browser supports navigator.vibrate"
          right={<Toggle checked={settings.haptics} onChange={(v) => patchSettings({ haptics: v })} label="Haptics" />}
        />
      </Group>
    </Scroll>
  );
}

// ===========================================================================
// Network
// ===========================================================================

function NetworkPage() {
  const settings = useOS((s) => s.settings);
  const offline = useOS((s) => s.sync.online === false);

  const toggleAirplane = (next: boolean) => {
    if (next) patchSettings({ airplane: true, wifi: false, cellular: false, bluetooth: false });
    else patchSettings({ airplane: false, wifi: true, cellular: true, bluetooth: true });
  };
  const toggleWifi = (next: boolean) => {
    if (settings.airplane) patchSettings({ airplane: false, wifi: true, cellular: true });
    else patchSettings({ wifi: next });
  };
  const toggleCellular = (next: boolean) => {
    if (settings.airplane) patchSettings({ airplane: false, cellular: true, wifi: true });
    else patchSettings({ cellular: next });
  };
  const toggleBluetooth = (next: boolean) => {
    if (settings.airplane) patchSettings({ airplane: false, bluetooth: true });
    else patchSettings({ bluetooth: next });
  };

  const stateTitle = settings.airplane ? 'Airplane Mode' : settings.wifi ? settings.wifiName : settings.cellular ? 'Cellular' : 'No Network';
  const stateSub = settings.airplane
    ? 'All wireless radios are off'
    : settings.wifi
      ? 'Wi-Fi connected · apps can reach the internet'
      : settings.cellular
        ? 'Using cellular data · apps can reach the internet'
        : 'No data connection';
  const stateIcon = settings.airplane ? 'airplane' : settings.wifi ? 'wifi' : settings.cellular ? 'cellular' : 'warning';

  return (
    <Scroll className="settings-scroll">
      <div className={cx('settings-status-card', settings.airplane && 'warn')} data-testid="settings-network-status">
        <div className="settings-status-icon">
          <Icon name={stateIcon} size={20} />
        </div>
        <div>
          <strong>{stateTitle}</strong>
          <span>{stateSub}</span>
        </div>
      </div>

      <Group header="Wireless" footer="These switches are simulated: they change the status bar and what NyxOS reports to apps, but they do not toggle your computer's real radios. Requests still travel over your browser connection.">
        <Row
          icon="airplane"
          iconBg="#ff9f0a"
          label="Airplane Mode"
          sub={settings.airplane ? 'On · Wi-Fi, Cellular and Bluetooth are off' : 'Off'}
          right={<Toggle checked={settings.airplane} onChange={toggleAirplane} label="Airplane Mode" />}
        />
        <Row
          icon="wifi"
          iconBg="#0a84ff"
          label="Wi-Fi"
          sub={settings.airplane ? 'Turned off by Airplane Mode' : settings.wifi ? `Connected to ${settings.wifiName}` : 'Off'}
          right={<Toggle checked={settings.wifi && !settings.airplane} onChange={toggleWifi} label="Wi-Fi" />}
        />
        <Row
          icon="cellular"
          iconBg="#30d158"
          label="Cellular"
          sub={settings.airplane ? 'Turned off by Airplane Mode' : settings.cellular ? '5G · Nyx Mobile (simulated)' : 'Off'}
          right={<Toggle checked={settings.cellular && !settings.airplane} onChange={toggleCellular} label="Cellular" />}
        />
        <Row
          icon="bluetooth"
          iconBg="#0a84ff"
          label="Bluetooth"
          sub={settings.airplane ? 'Turned off by Airplane Mode' : settings.bluetooth ? 'On · no accessories paired' : 'Off'}
          right={<Toggle checked={settings.bluetooth && !settings.airplane} onChange={toggleBluetooth} label="Bluetooth" />}
        />
      </Group>

      <Group header="This Browser">
        <Row
          icon={offline ? 'warning' : 'globe'}
          iconBg={offline ? '#ff9f0a' : '#30d158'}
          label="Browser Connection"
          value={offline ? 'Offline' : 'Online'}
          sub={offline ? 'Sync will resume when the browser reconnects' : 'navigator.onLine reports a connection; this is the real transport for NyxOS'}
        />
      </Group>
    </Scroll>
  );
}

// ===========================================================================
// Battery
// ===========================================================================

function BatteryPage() {
  const level = useOS((s) => s.batteryLevel);
  const settings = useOS((s) => s.settings);
  const charging = settings.charging;
  const low = level <= 20 && !charging;
  const barColor = charging ? '#30d158' : low ? '#ff453a' : settings.batterySaver ? '#ffd60a' : '#30d158';
  const stateText = charging ? 'Charging' : low ? 'Low Battery' : settings.batterySaver ? 'Low Power Mode' : 'On Battery';

  return (
    <Scroll className="settings-scroll">
      <div className="settings-battery-card" data-testid="settings-battery-card">
        <div className="settings-battery-top">
          <div>
            <div className="settings-battery-pct">{level}%</div>
            <div className="settings-battery-state">
              {charging && <Icon name="battery2" size={15} />}
              {stateText}
            </div>
          </div>
          <div className={cx('settings-battery-glyph', charging && 'charging', low && 'low')}>
            <span className="settings-battery-body">
              <i style={{ width: `${Math.max(0, Math.min(100, level))}%`, background: barColor }} />
            </span>
            <span className="settings-battery-nub" />
          </div>
        </div>
        <div className="settings-battery-track">
          <i style={{ width: `${Math.max(0, Math.min(100, level))}%`, background: barColor }} />
        </div>
        <div className="settings-battery-rates">
          <span>
            <Icon name="down2" size={13} /> {settings.batterySaver ? '1% every 180 s' : '1% every 90 s'}
          </span>
          <span>
            <Icon name="battery2" size={13} /> {charging ? '+1% every 60 s' : 'Plug in to charge'}
          </span>
        </div>
      </div>

      <Group header="Power" footer="The battery is simulated by the NyxOS kernel. At 0% while unplugged the screen turns off and the device locks until you wake and charge it.">
        <Row
          icon="battery2"
          iconBg="#30d158"
          label="Charging"
          sub="Simulate plugging in to power: +1% every 60 s up to 100%"
          right={<Toggle checked={settings.charging} onChange={(v) => patchSettings({ charging: v })} label="Charging" />}
        />
        <Row
          icon="battery"
          iconBg="#ffd60a"
          label="Low Power Mode"
          sub="Drains 1% every 180 s instead of every 90 s"
          right={<Toggle checked={settings.batterySaver} onChange={(v) => patchSettings({ batterySaver: v })} label="Low Power Mode" />}
        />
        <Row
          icon="battery"
          iconBg="#0a84ff"
          label="Show Battery Percentage"
          sub="Numeric percentage beside the battery in the status bar"
          right={
            <Toggle
              checked={settings.showBatteryPercent}
              onChange={(v) => patchSettings({ showBatteryPercent: v })}
              label="Show Battery Percentage"
            />
          }
        />
      </Group>

      <Group header="How the Simulation Works">
        <Row label="On battery" value="1% / 90 s" />
        <Row label="Low Power Mode" value="1% / 180 s" />
        <Row label="Charging" value="+1% / 60 s" />
        <Row label="At 0% (unplugged)" value="Screen sleeps & locks" />
        <Row label="Battery level" value={`${level}%`} sub="Saved with your device state and restored on every sync" />
      </Group>
      <div className="settings-note">
        Brightness, open apps and network activity do not change the drain rate. The kernel ticks every 30 seconds, so a full charge from 0% takes 60 minutes of
        charging and a full drain takes 45 hours (90 hours in Low Power Mode).
      </div>
    </Scroll>
  );
}

// ===========================================================================
// Notifications
// ===========================================================================

function NotificationsPage() {
  const notificationSettings = useOS((s) => s.notificationSettings);
  const customApps = useOS((s) => s.customApps);
  const delivered = useOS((s) => s.notifications);

  const apps = useMemo(
    () => [
      ...BUILTIN_IDS.map((id) => ({ id, name: BUILTIN_NAMES[id] || id })),
      ...Object.values(customApps).map((m) => ({ id: m.id, name: m.name })),
    ],
    [customApps],
  );
  const enabledCount = apps.filter((a) => notificationSettings[a.id] !== false).length;

  const setApp = (id: string, on: boolean) => {
    const current = useOS.getState().notificationSettings;
    useOS.getState().patchPersisted({ notificationSettings: { ...current, [id]: on } });
  };

  const clearAll = () => {
    const count = useOS.getState().notifications.length;
    if (count === 0) {
      toast('No delivered notifications to clear', 'info');
      return;
    }
    useOS.getState().clearNotifications();
    toast(`Cleared ${count} ${count === 1 ? 'notification' : 'notifications'}`, 'success');
  };

  return (
    <Scroll className="settings-scroll">
      <Group
        header={`Allow Notifications · ${enabledCount} of ${apps.length} on`}
        footer="Switching an app off drops its notifications before they reach Notification Centre. Permission prompts and system alerts are not affected."
      >
        {apps.map((a) => (
          <Row
            key={a.id}
            label={
              <span className="settings-app-label">
                <AppIcon id={a.id} size={26} radius={7} />
                <span>{a.name}</span>
              </span>
            }
            sub={customApps[a.id] ? `${customApps[a.id].developer} · package` : 'Built-in app'}
            right={<Toggle checked={notificationSettings[a.id] !== false} onChange={(v) => setApp(a.id, v)} label={`Notifications for ${a.name}`} />}
          />
        ))}
      </Group>

      <Group header="Delivered" footer="Delivered notifications are kept in memory for this session only; they are not synced to other browsers.">
        <Row
          icon="trash"
          iconBg="#ff453a"
          label="Clear All Delivered Notifications"
          sub={`${delivered.length} ${delivered.length === 1 ? 'notification' : 'notifications'} currently in Notification Centre`}
          danger
          onClick={clearAll}
          chevron
        />
      </Group>
    </Scroll>
  );
}

// ===========================================================================
// Privacy & Security
// ===========================================================================

function PrivacyPage() {
  const settings = useOS((s) => s.settings);
  const permissions = useOS((s) => s.permissions);
  const customApps = useOS((s) => s.customApps);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  const entries = useMemo(
    () =>
      Object.entries(permissions)
        .map(([appId, perms]) => ({
          appId,
          perms: Object.entries(perms || {}).filter(([, v]) => v === 'granted' || v === 'denied') as Array<[PermissionName, PermissionState]>,
        }))
        .filter((e) => e.perms.length > 0)
        .sort((a, b) => a.appId.localeCompare(b.appId)),
    [permissions],
  );
  const total = entries.reduce((n, e) => n + e.perms.length, 0);
  const nameOf = (id: string) => BUILTIN_NAMES[id] || customApps[id]?.name || id;

  return (
    <>
      <Scroll className="settings-scroll">
        <Group header="Location" footer="Location Services is a system-wide switch. Apps with location permission check it before reading a position.">
          <Row
            icon="location"
            iconBg="#0a84ff"
            label="Location Services"
            sub={settings.locationServices ? 'On · apps may request your location' : 'Off · location requests are denied'}
            right={<Toggle checked={settings.locationServices} onChange={(v) => patchSettings({ locationServices: v })} label="Location Services" />}
          />
        </Group>

        <div className="settings-group-head">
          <span>App Permissions{total > 0 ? ` · ${total}` : ''}</span>
          {total > 0 && (
            <button type="button" className="text-btn settings-reset-all" onClick={() => setConfirmResetAll(true)}>
              Reset All
            </button>
          )}
        </div>

        {total === 0 && (
          <EmptyState
            icon="lock"
            title="No Permission Requests Yet"
            text="When an app asks for the camera, photos, notifications or another capability, your answer shows up here. Reset a permission to make the app ask again."
          />
        )}

        {entries.map((entry) => (
          <Group key={entry.appId} header={nameOf(entry.appId)}>
            {entry.perms.map(([perm, state]) => {
              const meta = PERMISSION_LABELS[perm] || { label: perm, detail: '' };
              return (
                <Row
                  key={perm}
                  label={meta.label}
                  sub={meta.detail}
                  value={<span className={cx('settings-perm-val', state)}>{state === 'granted' ? 'Allowed' : 'Denied'}</span>}
                  right={
                    <button
                      type="button"
                      className="settings-reset-btn"
                      onClick={() => {
                        resetPermission(entry.appId, perm);
                        toast(`${meta.label} access reset for ${nameOf(entry.appId)}`, 'info');
                      }}
                      aria-label={`Reset ${meta.label} for ${nameOf(entry.appId)}`}
                    >
                      Reset
                    </button>
                  }
                />
              );
            })}
          </Group>
        ))}

        <div className="settings-note">
          Permission decisions are stored per app in your device state and synced to your private backend. Camera, Control Centre and package apps ask at runtime;
          package apps can only request permissions declared in their manifest.
        </div>
      </Scroll>

      <Confirm
        open={confirmResetAll}
        title="Reset all app permissions?"
        message="Every app will forget its Allowed or Denied decisions and ask again the next time it needs a capability."
        confirmLabel="Reset All"
        destructive
        onCancel={() => setConfirmResetAll(false)}
        onConfirm={() => {
          resetAllPermissions();
          setConfirmResetAll(false);
          toast('All app permissions reset', 'success');
        }}
      />
    </>
  );
}

// ===========================================================================
// Passcode
// ===========================================================================

interface PinFlow {
  mode: 'set' | 'change' | 'disable';
  stage: 'verify' | 'new' | 'confirm';
  first: string;
}

function SecurityPage() {
  const security = useOS((s) => s.security);
  const [flow, setFlow] = useState<PinFlow | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setFlow(null);
    setPin('');
    setError(null);
  };

  const start = (mode: PinFlow['mode']) => {
    setPin('');
    setError(null);
    setFlow({ mode, stage: mode === 'set' ? 'new' : 'verify', first: '' });
  };

  const complete = (value: string) => {
    if (!flow) return;
    if (flow.stage === 'verify') {
      if (value !== security.passcode) {
        setError('Incorrect passcode. Try again.');
        setPin('');
        playTone('error', 0.5);
        return;
      }
      if (flow.mode === 'disable') {
        useOS.getState().patchSecurity({ passcodeEnabled: false, passcode: null });
        reset();
        toast('Passcode turned off', 'success');
        return;
      }
      setPin('');
      setError(null);
      setFlow({ ...flow, stage: 'new', first: '' });
      return;
    }
    if (flow.stage === 'new') {
      if (/^(\d)\1{3}$/.test(value) || value === '1234' || value === '0000') {
        setError('That passcode is too easy to guess. Choose a different 4-digit code.');
        setPin('');
        playTone('error', 0.5);
        return;
      }
      setPin('');
      setError(null);
      setFlow({ ...flow, stage: 'confirm', first: value });
      return;
    }
    if (value !== flow.first) {
      setPin('');
      setError('Passcodes did not match. Enter a new passcode again.');
      setFlow({ ...flow, stage: 'new', first: '' });
      playTone('error', 0.5);
      return;
    }
    const mode = flow.mode;
    useOS.getState().patchSecurity({ passcodeEnabled: true, passcode: flow.first });
    reset();
    toast(mode === 'change' ? 'Passcode changed' : 'Passcode set', 'success');
  };

  const press = (digit: string) => {
    if (!flow || pin.length >= 4) return;
    const next = pin + digit;
    if (next.length === 4) {
      setPin(next);
      complete(next);
    } else {
      setPin(next);
      setError(null);
      playTone('key', 0.4);
    }
  };

  const backspace = () => {
    if (!flow) return;
    setPin((p) => p.slice(0, -1));
    setError(null);
  };

  const prompt = !flow
    ? ''
    : flow.stage === 'verify'
      ? 'Enter Current Passcode'
      : flow.stage === 'new'
        ? flow.mode === 'change'
          ? 'Enter New Passcode'
          : 'Create a Passcode'
        : 'Re-enter New Passcode';
  const sub = !flow
    ? ''
    : flow.stage === 'verify'
      ? 'Confirm the current passcode to continue.'
      : 'Pick 4 digits you will remember. Repeated digits and 1234 are rejected.';

  return (
    <Scroll className="settings-scroll">
      <Group
        header="Lock Screen Passcode"
        footer="The passcode is checked by the NyxOS lock screen on this device. It is saved inside your synced device state and is separate from the owner passcode that protects the backend account."
      >
        <Row
          icon="lock"
          iconBg={security.passcodeEnabled ? '#30d158' : '#8e8e93'}
          label="Passcode"
          value={security.passcodeEnabled ? 'On' : 'Off'}
          sub={security.passcodeEnabled ? 'The lock screen asks for 4 digits when waking from sleep' : 'No passcode set'}
        />
        {!security.passcodeEnabled && (
          <Row icon="key" iconBg="#0a84ff" label="Set Passcode" sub="Create a 4-digit lock screen passcode" onClick={() => start('set')} chevron />
        )}
        {security.passcodeEnabled && (
          <Row icon="key" iconBg="#0a84ff" label="Change Passcode" sub="Verify the current code, then pick a new one" onClick={() => start('change')} chevron />
        )}
        {security.passcodeEnabled && (
          <Row icon="unlock" iconBg="#ff453a" label="Turn Off Passcode" danger sub="Requires the current passcode" onClick={() => start('disable')} chevron />
        )}
      </Group>

      {flow && (
        <div className="settings-pin-panel" data-testid="passcode-panel">
          <div className="settings-pin-title">{prompt}</div>
          <div className="settings-pin-sub">{sub}</div>
          <div className="settings-pin-dots" role="status" aria-label={`${pin.length} of 4 digits entered`}>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cx('settings-pin-dot', i < pin.length && 'filled')} />
            ))}
          </div>
          {error && (
            <div className="settings-pin-error" role="alert">
              {error}
            </div>
          )}
          <div className="settings-pin-pad">
            {PIN_KEYS.map((k) =>
              k === '' ? (
                <span key="blank" />
              ) : k === 'del' ? (
                <button key="del" type="button" className="settings-pin-key settings-pin-del" onClick={backspace} aria-label="Delete digit">
                  <Icon name="x" size={18} strokeWidth={2.2} />
                </button>
              ) : (
                <button key={k} type="button" className="settings-pin-key" onClick={() => press(k)} aria-label={`Digit ${k}`} data-testid={`pin-key-${k}`}>
                  {k}
                </button>
              ),
            )}
          </div>
          <button type="button" className="text-btn settings-pin-cancel" onClick={reset}>
            Cancel
          </button>
        </div>
      )}

      <Group header="Good to Know">
        <Row
          icon="info"
          iconBg="#5e5ce6"
          label="Lock screen gate, not encryption"
          sub="The passcode is stored with your synced device state so the lock screen can verify it. It does not encrypt data and does not replace the owner passcode used to sign in to the backend."
        />
      </Group>
    </Scroll>
  );
}

// ===========================================================================
// Sessions
// ===========================================================================

function describeUA(ua: string): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} on ${os}` : browser;
}

function SessionsPage() {
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.sessions();
      setSessions(res.sessions);
      setError(null);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (id: string) => {
    setRevoking(id);
    try {
      const res = await api.revokeSession(id);
      if (res.revokedCurrent) {
        await signOut();
        return;
      }
      toast('Session revoked', 'info');
      await load();
    } catch (err) {
      toast(formatError(err), 'error');
    } finally {
      setRevoking(null);
    }
  };

  return (
    <>
      <Scroll className="settings-scroll">
        <Group
          header="Active Sessions"
          footer="Every browser sign-in creates a session. Revoking one signs that browser out on its next request. Revoking the session marked This browser signs you out here as well."
        >
          {loading && sessions === null && (
            <div className="settings-inline-loading">
              <Spinner size={16} /> Loading sessions…
            </div>
          )}
          {error && sessions === null && (
            <div className="settings-inline-msg err" role="alert">
              <Icon name="warning" size={15} />
              <span>{error}</span>
            </div>
          )}
          {sessions &&
            sessions.map((s) => {
              const live = !s.revokedAt;
              return (
                <Row
                  key={s.id}
                  icon="device"
                  iconBg={s.current ? '#30d158' : live ? '#5e5ce6' : '#48484a'}
                  label={
                    <>
                      {describeUA(s.userAgent)}
                      {s.current && <span className="settings-current-tag">This browser</span>}
                    </>
                  }
                  sub={`${s.ip || 'unknown ip'} · signed in ${new Date(s.createdAt).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}${live ? ` · active ${timeAgo(Date.parse(s.lastSeenAt))}` : ' · revoked'}`}
                  right={
                    live ? (
                      <button
                        type="button"
                        className="settings-reset-btn danger"
                        disabled={revoking === s.id}
                        onClick={() => void revoke(s.id)}
                        data-testid={`session-revoke-${s.id}`}
                      >
                        {revoking === s.id ? 'Revoking…' : s.current ? 'Sign Out' : 'Revoke'}
                      </button>
                    ) : (
                      <span className="settings-revoked">Revoked</span>
                    )
                  }
                />
              );
            })}
        </Group>

        {error && sessions !== null && (
          <div className="settings-inline-msg err" role="alert">
            <Icon name="warning" size={15} />
            <span>{error}</span>
          </div>
        )}

        <Group>
          <Row
            icon="refresh"
            iconBg="#0a84ff"
            label="Refresh Sessions"
            sub={loading ? 'Loading…' : 'Reload the list from the backend'}
            onClick={() => void load()}
            chevron
          />
        </Group>

        <Group>
          <Row
            icon="power"
            iconBg="#ff453a"
            label="Sign Out of This Browser"
            danger
            sub="Ends this session and clears local cached state"
            onClick={() => setConfirmSignOut(true)}
            chevron
          />
        </Group>
        <div className="settings-note">Sessions expire automatically. Logging out from another browser with Revoke takes effect immediately on the backend.</div>
      </Scroll>

      <Confirm
        open={confirmSignOut}
        title="Sign out of NyxOS?"
        message="This ends your session and clears the cached device state on this browser. Your synced data stays on the backend."
        confirmLabel="Sign Out"
        destructive
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => void signOut()}
      />
    </>
  );
}

// ===========================================================================
// Sync & Storage
// ===========================================================================

function formatUptime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
}

function formatWhen(ts: number | null): string {
  if (!ts) return 'Never';
  return `${timeAgo(ts)} · ${new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

function formatIsoWhen(iso: string | null): string {
  if (!iso) return 'Never';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return `${timeAgo(ts)} · ${new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
}

function SyncPage() {
  const sync = useOS((s) => s.sync);
  const deviceName = useOS((s) => s.deviceName);
  const customApps = useOS((s) => s.customApps);
  const vfs = useVfs();
  const usage = vfs.usage();
  const usedPct = Math.min(100, (usage.bytes / FS_QUOTA_BYTES) * 100);

  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [snapshotting, setSnapshotting] = useState(false);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const st = await api.systemStatus();
      setStatus(st);
      setStatusError(null);
    } catch (err) {
      setStatusError(formatError(err));
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const doSync = async () => {
    setSyncing(true);
    try {
      await syncNow();
      const st = useOS.getState().sync;
      if (st.status === 'synced') toast('State and files synced', 'success');
      else toast(st.error || `Sync status: ${st.status}`, 'error');
      await loadStatus();
    } catch (err) {
      toast(formatError(err), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const takeSnapshot = async () => {
    setSnapshotting(true);
    try {
      const res = await api.snapshot();
      if (res.ok) toast('Server snapshot pushed to the state repository', 'success');
      else toast(res.snapshot.lastError || 'Snapshot failed', 'error');
      await loadStatus();
    } catch (err) {
      toast(formatError(err), 'error');
    } finally {
      setSnapshotting(false);
    }
  };

  const exportState = () => {
    const snapshot = getPersistedSnapshot();
    const slug = deviceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'device';
    downloadBlob(`nyxos-${slug}-state.json`, JSON.stringify(snapshot, null, 2), 'application/json');
    toast('State snapshot exported as JSON', 'success');
  };

  const packageBytes = Object.values(customApps).reduce((n, m) => n + (m.sizeBytes || 0), 0);

  return (
    <Scroll className="settings-scroll">
      <Group header="This Device" footer="State pushes are debounced and retried automatically; file changes flush a few seconds later. Everything is stored per owner account on the backend.">
        <Row label="Sync Status" value={sync.status} sub={sync.error || undefined} />
        <Row label="Device ID" value={sync.deviceId || 'Not connected'} />
        <Row label="Revision" value={sync.revision === null ? '—' : `#${sync.revision}`} sub="Increments on every accepted state push" />
        <Row label="Last State Sync" value={formatWhen(sync.lastSyncAt)} />
        <Row label="Last File Sync" value={formatWhen(sync.lastFsSyncAt)} />
      </Group>

      <div className="settings-actions-row">
        <PillButton onClick={() => void doSync()} disabled={syncing}>
          {syncing ? <Spinner size={14} /> : <Icon name="sync" size={15} />}
          {syncing ? 'Syncing…' : 'Sync Now'}
        </PillButton>
        <PillButton tone="gray" onClick={exportState}>
          <Icon name="download" size={15} /> Export State JSON
        </PillButton>
      </div>

      <Group header="Local Storage">
        <div className="settings-storage-row">
          <div className="settings-storage-head">
            <span>Virtual filesystem</span>
            <strong>
              {formatBytes(usage.bytes)} of {formatBytes(FS_QUOTA_BYTES)}
            </strong>
          </div>
          <div className="settings-storage-track">
            <i style={{ width: `${usedPct}%` }} />
          </div>
          <div className="settings-storage-sub">
            {usage.files} {usage.files === 1 ? 'file' : 'files'} in /var/mobile · stored in IndexedDB and synced to the backend
          </div>
        </div>
        <Row label="Package Storage" value={`${Object.keys(customApps).length} installed`} sub={`${formatBytes(packageBytes)} of package archives in IndexedDB · ${Object.keys(customApps).length ? `${Object.keys(customApps).length} `.trim() : ''}`} />
        <Row label="Cached State" value="localStorage" sub="nyxos.persisted.v1 — lets the device open offline and boot instantly" />
      </Group>

      <Group
        header="Server"
        footer="The backend keeps a persistent Postgres-compatible database (PGlite) and periodically pushes an encrypted snapshot (AES-256-GCM, scrypt key) to a private GitHub state repository. On a cold start with an empty database it restores the latest snapshot. Setting DATABASE_URL switches to managed Postgres and disables snapshots."
      >
        {statusLoading && !status && (
          <div className="settings-inline-loading">
            <Spinner size={16} /> Contacting backend…
          </div>
        )}
        {statusError && !status && (
          <div className="settings-inline-msg err" role="alert">
            <Icon name="warning" size={15} />
            <span>{statusError}</span>
          </div>
        )}
        {status && (
          <>
            <Row label="Persistence" value={status.persistence} />
            <Row label="Database Engine" value={status.db === 'pg' ? 'Managed Postgres' : 'PGlite (embedded)'} />
            <Row
              label="Snapshot Repository"
              value={!status.snapshot.enabled ? 'Disabled' : status.snapshot.pending ? 'Push pending' : 'Enabled'}
              sub={status.snapshot.lastError ? `Last error: ${status.snapshot.lastError}` : undefined}
            />
            <Row label="Snapshots Stored" value={String(status.snapshot.snapshots)} />
            <Row
              label="Last Snapshot"
              value={status.snapshot.lastSnapshotAt ? formatIsoWhen(status.snapshot.lastSnapshotAt) : 'Never'}
              sub={status.snapshot.lastSnapshotBytes != null ? `${formatBytes(status.snapshot.lastSnapshotBytes)} encrypted` : undefined}
            />
            <Row
              label="Restored at Boot"
              value={status.snapshot.restoredAt ? formatIsoWhen(status.snapshot.restoredAt) : 'Not this boot'}
              sub={status.snapshot.restoredRows != null ? `${status.snapshot.restoredRows} rows from the latest snapshot` : undefined}
            />
            <Row label="Backend Counts" value={`${status.counts.devices} devices · ${status.counts.apps} apps · ${status.counts.installations} installs`} />
            <Row label="Server Uptime" value={formatUptime(status.uptimeSeconds)} />
          </>
        )}
        {statusError && status && (
          <div className="settings-inline-msg err" role="alert">
            <Icon name="warning" size={15} />
            <span>Refresh failed: {statusError}</span>
          </div>
        )}
      </Group>

      <div className="settings-actions-row">
        <PillButton tone="gray" onClick={() => void loadStatus()} disabled={statusLoading}>
          {statusLoading ? <Spinner size={14} /> : <Icon name="refresh" size={15} />}
          Refresh Status
        </PillButton>
        <PillButton tone="gray" onClick={() => void takeSnapshot()} disabled={snapshotting || !status?.snapshot.enabled}>
          {snapshotting ? <Spinner size={14} /> : <Icon name="upload" size={15} />}
          {snapshotting ? 'Pushing…' : 'Snapshot Now'}
        </PillButton>
      </div>
      <div className="settings-note">
        Snapshot Now asks the backend to flush the database to the encrypted snapshot repository immediately. It is disabled when snapshot persistence is off.
      </div>
    </Scroll>
  );
}

// ===========================================================================
// Developer
// ===========================================================================

function DeveloperPage() {
  const customApps = useOS((s) => s.customApps);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const sideloadRef = useRef<HTMLInputElement>(null);
  const publishRef = useRef<HTMLInputElement>(null);
  const installed = useMemo(() => Object.values(customApps).sort((a, b) => a.name.localeCompare(b.name)), [customApps]);

  const onSideloadPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('sideload');
    setMsg(null);
    try {
      const meta = await sideloadFile(file);
      setMsg({ kind: 'ok', text: `Installed ${meta.name} ${meta.version} (${formatBytes(meta.sizeBytes)}) from ${file.name}. It is now on your Home Screen.` });
      toast(`${meta.name} installed`, 'success');
    } catch (err) {
      setMsg({ kind: 'err', text: formatError(err) });
    } finally {
      setBusy(null);
    }
  };

  const onPublishFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('publish-file');
    setMsg(null);
    try {
      const buf = await file.arrayBuffer();
      if (buf.byteLength > 1.6 * 1024 * 1024) throw new Error('Package is larger than 1.6 MB');
      const res = await publishPackageBytes(new Uint8Array(buf));
      setMsg({ kind: 'ok', text: `${res.created ? 'Published' : 'Updated'} ${res.name} ${res.version} in the catalog.` });
      toast(`${res.name} ${res.version} ${res.created ? 'published' : 'updated'}`, 'success');
    } catch (err) {
      setMsg({ kind: 'err', text: formatError(err) });
    } finally {
      setBusy(null);
    }
  };

  const publishInstalled = async (id: string) => {
    setBusy(`pub:${id}`);
    setMsg(null);
    try {
      const stored = await getPackage(id);
      if (!stored) throw new Error('Package bytes are not stored on this device. Sideload or download it again first.');
      const res = await publishPackageBytes(new Uint8Array(stored.bytes));
      setMsg({ kind: 'ok', text: `${res.created ? 'Published' : 'Updated'} ${res.name} ${res.version} in the catalog.` });
      toast(`${res.name} ${res.version} ${res.created ? 'published' : 'updated'}`, 'success');
    } catch (err) {
      setMsg({ kind: 'err', text: formatError(err) });
    } finally {
      setBusy(null);
    }
  };

  const resetSettings = () => {
    patchSettings(defaultSettings());
    setConfirmReset(false);
    toast('Settings restored to defaults', 'success');
  };

  return (
    <>
      <Scroll className="settings-scroll">
        {msg && (
          <div className={cx('settings-dev-msg', msg.kind === 'err' ? 'err' : 'ok')} role={msg.kind === 'err' ? 'alert' : 'status'}>
            <Icon name={msg.kind === 'err' ? 'warning' : 'check'} size={15} />
            <span>{msg.text}</span>
          </div>
        )}

        <div className="group-header" style={{ paddingTop: 4 }}>
          Sideload a Package
        </div>
        <div className="settings-dev-card">
          <div className="settings-dev-card-title">Install from a .nyxapp file</div>
          <div className="settings-dev-card-copy">
            The archive is validated on this device before anything is installed: a ZIP (max 1.6 MB, 60 files) containing <code>manifest.json</code> and{' '}
            <code>index.html</code>, with a reverse-DNS id, semver version and no external scripts.
          </div>
          <div className="settings-dev-actions">
            <input
              ref={sideloadRef}
              type="file"
              accept=".nyxapp,application/zip"
              className="store-hidden-input"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => void onSideloadPick(e)}
            />
            <PillButton onClick={() => sideloadRef.current?.click()} disabled={busy !== null}>
              {busy === 'sideload' ? <Spinner size={14} /> : <Icon name="upload" size={15} />}
              {busy === 'sideload' ? 'Installing…' : 'Choose .nyxapp File'}
            </PillButton>
          </div>
        </div>

        <div className="group-header">Publish to Catalog</div>
        <div className="settings-dev-card">
          <div className="settings-dev-card-title">Packages installed on this device</div>
          <div className="settings-dev-card-copy">
            Publishes the stored archive to your private backend catalog. New ids create a listing; existing ids must carry a higher version. Requires an owner
            session and publishes are rate-limited to 20 per hour.
          </div>
          {installed.length === 0 && <div className="settings-dev-empty">No package apps installed. Sideload one above or install one from the App Store first.</div>}
          <div className="settings-pub-list">
            {installed.map((m) => (
              <div key={m.id} className="settings-pub-row">
                <AppIcon id={m.id} size={34} radius={9} />
                <div className="settings-pub-body">
                  <div className="settings-pub-name">{m.name}</div>
                  <div className="settings-pub-meta">
                    {m.id} · v{m.version}
                    {m.source === 'sideload' ? ' · sideloaded' : ''}
                  </div>
                </div>
                <button type="button" className="settings-pub-btn" disabled={busy !== null} onClick={() => void publishInstalled(m.id)}>
                  {busy === `pub:${m.id}` ? <Spinner size={12} /> : <Icon name="rocket" size={14} />}
                  Publish
                </button>
              </div>
            ))}
          </div>
          <div className="settings-dev-actions">
            <input
              ref={publishRef}
              type="file"
              accept=".nyxapp,application/zip"
              className="store-hidden-input"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => void onPublishFile(e)}
            />
            <PillButton tone="gray" onClick={() => publishRef.current?.click()} disabled={busy !== null}>
              {busy === 'publish-file' ? <Spinner size={14} /> : <Icon name="rocket" size={15} />}
              {busy === 'publish-file' ? 'Publishing…' : 'Publish .nyxapp File'}
            </PillButton>
          </div>
        </div>

        <div className="group-header">.nyxapp Format</div>
        <div className="settings-dev-card">
          <div className="settings-dev-card-title">What is inside a package</div>
          <pre className="store-doc-pre">{`archive.zip  →  rename to .nyxapp
├── manifest.json
│   { "id": "com.dev.app", "name": "App", "version": "1.0.0",
│     "developer": "Dev", "category": "Utilities",
│     "icon": "<svg …>", "accent": "#0a84ff",
│     "permissions": ["notifications"] }
└── index.html   (inline CSS + JS, no external scripts)`}</pre>
          <div className="settings-dev-card-copy" style={{ marginTop: 8 }}>
            At runtime the app runs in an iframe with <code>sandbox=&quot;allow-scripts&quot;</code> and talks to NyxOS through the injected <code>window.nyx</code>{' '}
            bridge: <code>storage.get/set/remove</code>, <code>notify</code>, <code>clipboard.read/write</code>, <code>files.read/write/list/remove</code>,{' '}
            <code>permissions.request/status</code>, <code>system.info</code>, <code>setTitle</code>, <code>close</code>, <code>vibrate</code> and{' '}
            <code>on(&apos;theme&apos; | &apos;resume&apos; | &apos;pause&apos;, cb)</code>. Storage persists in the app&apos;s VFS container and syncs with your device.
          </div>
          <div className="settings-dev-card-copy" style={{ marginTop: 8 }}>
            These are web apps, not native iOS binaries. NyxOS cannot execute IPA files or App Store builds — a native app would need a real iPhone or a cloud
            device farm.
          </div>
        </div>

        <div className="group-header">Danger Zone</div>
        <Group>
          <Row icon="refresh" iconBg="#ff9f0a" label="Reset All Settings" danger sub="Appearance, wallpaper, network, brightness, sound, auto-lock and battery return to defaults. Apps, files and permissions are kept." onClick={() => setConfirmReset(true)} chevron />
          <Row icon="power" iconBg="#ff453a" label="Sign Out" danger sub="Ends this session and clears local cached state on this browser" onClick={() => setConfirmSignOut(true)} chevron />
        </Group>
        <div className="settings-foot">NyxOS 1.0 · Build {BUILD_STAMP} · Developer options</div>
      </Scroll>

      <Confirm
        open={confirmReset}
        title="Reset all settings?"
        message="Appearance, wallpaper, network switches, brightness, volume, text size, auto-lock, battery simulation and notification defaults will be restored. Your apps, files, notes and permissions are not touched."
        confirmLabel="Reset Settings"
        destructive
        onCancel={() => setConfirmReset(false)}
        onConfirm={resetSettings}
      />
      <Confirm
        open={confirmSignOut}
        title="Sign out of NyxOS?"
        message="This ends your session and clears the cached device state on this browser. Your synced data, packages and files stay on the backend."
        confirmLabel="Sign Out"
        destructive
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => void signOut()}
      />
    </>
  );
}
