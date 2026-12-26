import { strFromU8, unzipSync } from 'fflate';
import { api, ApiError } from '../lib/api';
import type { PackageMeta, PermissionName, PersistedState } from '../lib/types';
import { bytesToBase64, clamp, uid } from '../lib/util';
import { playTone } from './AudioBus';
import { clearLocalPersisted } from './persist';
import { deletePackage, getPackage, putPackage } from './pkgStore';
import { vfs } from './VFS';
import { BUILTIN_IDS, getPersistedSnapshot, resolveAppearance, useOS } from './store';

export const PERMISSION_LABELS: Record<PermissionName, { label: string; detail: string }> = {
  camera: { label: 'Camera', detail: 'take photos and record video' },
  photos: { label: 'Photos', detail: 'access photos in your library' },
  contacts: { label: 'Contacts', detail: 'access your contacts' },
  calendar: { label: 'Calendar', detail: 'access your calendar events' },
  reminders: { label: 'Reminders', detail: 'access your reminders' },
  notifications: { label: 'Notifications', detail: 'send you notifications' },
  microphone: { label: 'Microphone', detail: 'use the microphone' },
  location: { label: 'Location', detail: 'use your location' },
  files: { label: 'Files', detail: 'access files in your documents' },
  clipboard: { label: 'Clipboard', detail: 'read and write the clipboard' },
  motion: { label: 'Motion & Fitness', detail: 'access device motion' },
};

export const ALL_PERMISSIONS = Object.keys(PERMISSION_LABELS) as PermissionName[];

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function formatError(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}

// ---------------------------------------------------------------------------
// Appearance
// ---------------------------------------------------------------------------

export function applyDocumentTheme(): void {
  const s = useOS.getState();
  const theme = resolveAppearance(s.settings.appearance);
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.textsize = s.settings.textSize;
  root.dataset.reduceMotion = s.settings.reduceMotion ? '1' : '0';
  root.style.setProperty('--os-brightness', String(clamp(s.settings.brightness, 0.3, 1)));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#08080c' : '#e9e9ef');
}

let themeSubscribed = false;
function subscribeTheme(): void {
  if (themeSubscribed) return;
  themeSubscribed = true;
  applyDocumentTheme();
  useOS.subscribe((s, prev) => {
    if (
      s.settings.appearance !== prev.settings.appearance ||
      s.settings.textSize !== prev.settings.textSize ||
      s.settings.reduceMotion !== prev.settings.reduceMotion ||
      s.settings.brightness !== prev.settings.brightness
    ) {
      applyDocumentTheme();
    }
  });
  try {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyDocumentTheme());
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Power / boot / lock
// ---------------------------------------------------------------------------

let bootTimer: ReturnType<typeof setInterval> | null = null;

export function bootDevice(): void {
  const s = useOS.getState();
  if (bootTimer) clearInterval(bootTimer);
  useOS.setState({
    booting: true,
    bootProgress: 0,
    poweredOff: false,
    screenOn: true,
    locked: true,
    currentApp: null,
    switcherOpen: false,
    controlCentreOpen: false,
    notificationCentreOpen: false,
    spotlightOpen: false,
    sheet: null,
    permissionPrompt: null,
    toasts: [],
    bootCount: s.bootCount + 1,
  });
  let p = 0;
  bootTimer = setInterval(() => {
    p += 0.09 + Math.random() * 0.07;
    if (p >= 1) {
      if (bootTimer) clearInterval(bootTimer);
      bootTimer = null;
      useOS.setState({ booting: false, bootProgress: 1 });
    } else {
      useOS.setState({ bootProgress: p });
    }
  }, 95);
}

export function shutdownDevice(): void {
  if (bootTimer) {
    clearInterval(bootTimer);
    bootTimer = null;
  }
  useOS.setState({
    booting: false,
    poweredOff: true,
    screenOn: false,
    locked: true,
    currentApp: null,
    switcherOpen: false,
    controlCentreOpen: false,
    notificationCentreOpen: false,
    spotlightOpen: false,
    sheet: null,
    permissionPrompt: null,
  });
}

export function restartDevice(): void {
  shutdownDevice();
  setTimeout(() => bootDevice(), 450);
}

export function sleepDevice(): void {
  useOS.setState({ screenOn: false, locked: true, controlCentreOpen: false, notificationCentreOpen: false, spotlightOpen: false, sheet: null });
}

export function wakeDevice(): void {
  useOS.setState({ screenOn: true });
}

export function togglePowerButton(): void {
  const s = useOS.getState();
  if (s.poweredOff) {
    bootDevice();
    return;
  }
  if (s.screenOn) {
    playTone('lock', s.settings.silent ? 0 : s.settings.volume);
    sleepDevice();
  } else {
    wakeDevice();
  }
}

export function lockDevice(): void {
  const s = useOS.getState();
  if (!s.screenOn || s.poweredOff) return;
  playTone('lock', s.settings.silent ? 0 : s.settings.volume);
  useOS.setState({
    locked: true,
    switcherOpen: false,
    controlCentreOpen: false,
    notificationCentreOpen: false,
    spotlightOpen: false,
    sheet: null,
    permissionPrompt: null,
  });
}

export function unlockDevice(): void {
  const s = useOS.getState();
  if (s.poweredOff || s.booting) return;
  useOS.setState({
    locked: false,
    screenOn: true,
    controlCentreOpen: false,
    notificationCentreOpen: false,
    spotlightOpen: false,
    sheet: null,
  });
  playTone('unlock', s.settings.silent ? 0 : s.settings.volume);
  touchActivity();
}

let lastActivity = Date.now();
export function touchActivity(): void {
  lastActivity = Date.now();
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

export function appExists(id: string): boolean {
  return (BUILTIN_IDS as readonly string[]).includes(id) || !!useOS.getState().customApps[id];
}

export function openApp(id: string): void {
  const s = useOS.getState();
  if (s.locked || s.booting || s.poweredOff) return;
  if (!appExists(id)) {
    s.pushToast('App is not installed', 'error');
    return;
  }
  s.openApp(id);
}

export function goHome(): void {
  useOS.getState().goHome();
}

export function openSwitcher(): void {
  const s = useOS.getState();
  if (s.locked) return;
  const recents = s.currentApp ? [s.currentApp, ...s.recents.filter((r) => r !== s.currentApp)] : s.recents;
  useOS.setState({ recents, switcherOpen: true, controlCentreOpen: false, notificationCentreOpen: false, spotlightOpen: false, sheet: null });
}

// ---------------------------------------------------------------------------
// Notifications & permissions
// ---------------------------------------------------------------------------

export function notify(opts: { appId: string; title: string; body: string; sound?: boolean; tag?: string; time?: number }): void {
  const s = useOS.getState();
  useOS.getState().pushNotification({ appId: opts.appId, title: opts.title, body: opts.body, tag: opts.tag, time: opts.time });
  if (opts.sound !== false && !s.settings.silent && s.settings.volume > 0.02) {
    playTone('chime', s.settings.volume);
  }
}

export async function requestPermission(appId: string, perm: PermissionName, appName?: string, icon?: string): Promise<boolean> {
  const s = useOS.getState();
  const existing = s.permissions[appId]?.[perm];
  if (existing === 'granted') return true;
  if (existing === 'denied') return false;
  const name = appName || s.customApps[appId]?.name || appId;
  const ok = await new Promise<boolean>((resolve) => {
    useOS.setState({ permissionPrompt: { appId, appName: name, icon, permission: perm, resolve } });
  });
  useOS.setState((st) => ({
    permissionPrompt: null,
    permissions: { ...st.permissions, [appId]: { ...(st.permissions[appId] || {}), [perm]: ok ? 'granted' : 'denied' } },
    pushCount: st.pushCount + 1,
  }));
  return ok;
}

export function resetPermission(appId: string, perm: PermissionName): void {
  useOS.setState((st) => {
    const appPerms = { ...(st.permissions[appId] || {}) };
    delete appPerms[perm];
    return { permissions: { ...st.permissions, [appId]: appPerms }, pushCount: st.pushCount + 1 };
  });
}

export function resetAllPermissions(): void {
  useOS.setState((st) => ({ permissions: {}, pushCount: st.pushCount + 1 }));
}

// ---------------------------------------------------------------------------
// Packages: install / uninstall / sideload / publish
// ---------------------------------------------------------------------------

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return uid('sha_');
  }
}

export interface ParsedLocalPackage {
  manifest: {
    id: string;
    name: string;
    version: string;
    build?: string;
    developer: string;
    category: string;
    tagline?: string;
    description?: string;
    accent?: string;
    icon?: string;
    permissions?: PermissionName[];
    backgroundModes?: string[];
    screenshots?: string[];
  };
  indexHtml: string;
  sha256: string;
  sizeBytes: number;
}

const ID_RE = /^[a-z][a-z0-9]*(\.[a-z0-9][a-z0-9-]*)+$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const VALID_PERMS = new Set<string>(ALL_PERMISSIONS);

export async function parseNyxPackage(bytes: Uint8Array): Promise<ParsedLocalPackage> {
  if (bytes.byteLength === 0) throw new Error('Package is empty');
  if (bytes.byteLength > 1.6 * 1024 * 1024) throw new Error('Package is larger than 1.6 MB');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (file.name.startsWith('/') || file.name.includes('\\') || file.name.split('/').includes('..')) {
          throw new Error('Package contains an unsafe path');
        }
        return true;
      },
    });
  } catch (err) {
    throw new Error((err as Error).message.includes('unsafe') ? (err as Error).message : 'Not a valid .nyxapp archive');
  }
  const names = Object.keys(files);
  if (names.length > 60) throw new Error('Package contains too many files');
  if (!files['manifest.json']) throw new Error('manifest.json is missing');
  if (!files['index.html']) throw new Error('index.html is missing');
  let manifest: ParsedLocalPackage['manifest'];
  try {
    manifest = JSON.parse(strFromU8(files['manifest.json']));
  } catch {
    throw new Error('manifest.json is not valid JSON');
  }
  if (!manifest || typeof manifest !== 'object') throw new Error('manifest.json must be an object');
  if (typeof manifest.id !== 'string' || !ID_RE.test(manifest.id)) throw new Error('manifest.id must be a reverse-DNS id like com.dev.app');
  if (typeof manifest.name !== 'string' || !manifest.name.trim() || manifest.name.length > 40) throw new Error('manifest.name is required (max 40 chars)');
  if (typeof manifest.version !== 'string' || !VERSION_RE.test(manifest.version)) throw new Error('manifest.version must be semver x.y.z');
  if (typeof manifest.developer !== 'string' || !manifest.developer.trim()) throw new Error('manifest.developer is required');
  if (typeof manifest.category !== 'string' || !manifest.category.trim()) throw new Error('manifest.category is required');
  const indexHtml = strFromU8(files['index.html']);
  if (indexHtml.length > 400_000) throw new Error('index.html is larger than 400 KB');
  if (/<script[^>]+src\s*=\s*["']https?:/i.test(indexHtml)) throw new Error('External scripts are not allowed in packages');
  if (manifest.permissions && (!Array.isArray(manifest.permissions) || manifest.permissions.some((p) => !VALID_PERMS.has(p)))) {
    throw new Error('manifest.permissions contains an unknown permission');
  }
  if (manifest.icon && (typeof manifest.icon !== 'string' || manifest.icon.length > 24_000 || !/^\s*<svg[\s>]/i.test(manifest.icon))) {
    throw new Error('manifest.icon must be an inline <svg> string');
  }
  if (manifest.accent && !/^#[0-9a-fA-F]{6}$/.test(manifest.accent)) throw new Error('manifest.accent must be a hex colour');
  return { manifest, indexHtml, sha256: await sha256Hex(bytes), sizeBytes: bytes.byteLength };
}

export async function installPackageBytes(bytes: Uint8Array, source: 'store' | 'sideload'): Promise<PackageMeta> {
  const parsed = await parseNyxPackage(bytes);
  const m = parsed.manifest;
  const state = useOS.getState();
  const existing = state.customApps[m.id];
  if (existing && compareVersions(m.version, existing.version) < 0) {
    throw new Error(`A newer version (${existing.version}) is already installed`);
  }
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const now = Date.now();
  const stored = await putPackage({ appId: m.id, version: m.version, sha256: parsed.sha256, bytes: buffer, installedAt: existing?.installedAt || now });
  const meta: PackageMeta = {
    id: m.id,
    name: m.name.trim(),
    version: m.version,
    build: m.build || null,
    developer: m.developer.trim(),
    category: m.category.trim(),
    tagline: m.tagline || '',
    description: m.description || '',
    accent: m.accent || '#0a84ff',
    icon: m.icon || '',
    permissions: m.permissions || [],
    backgroundModes: m.backgroundModes || [],
    sizeBytes: parsed.sizeBytes,
    sha256: parsed.sha256,
    source,
    installedAt: existing?.installedAt || now,
    updatedAt: now,
  };
  state.addCustomApp(meta);
  const deviceId = useOS.getState().sync.deviceId;
  if (deviceId) {
    api.addInstallation(deviceId, { appId: meta.id, version: meta.version, source }).catch(() => undefined);
  }
  return meta;
}

export async function installFromCatalog(appId: string): Promise<PackageMeta> {
  const setJob = (patch: { status: 'downloading' | 'installing' | 'error'; error?: string } | null) =>
    useOS.setState((s) => {
      const jobs = { ...s.installJobs };
      if (patch) jobs[appId] = patch;
      else delete jobs[appId];
      return { installJobs: jobs };
    });
  setJob({ status: 'downloading' });
  try {
    const { bytes } = await api.packageBytes(appId);
    setJob({ status: 'installing' });
    const meta = await installPackageBytes(bytes, 'store');
    const cat = useOS.getState();
    cat.catalogTick++;
    useOS.setState({ catalogTick: cat.catalogTick + 1, installJobs: Object.fromEntries(Object.entries(cat.installJobs).filter(([k]) => k !== appId)) });
    return meta;
  } catch (err) {
    setJob({ status: 'error', error: formatError(err) });
    throw err;
  }
}

export async function uninstallApp(appId: string): Promise<void> {
  const s = useOS.getState();
  if ((BUILTIN_IDS as readonly string[]).includes(appId)) return;
  await deletePackage(appId);
  s.removeCustomApp(appId);
  try {
    vfs.remove(`/var/mobile/Containers/Data/Application/${appId}`);
  } catch {
    /* ignore */
  }
  const deviceId = useOS.getState().sync.deviceId;
  if (deviceId) api.removeInstallation(deviceId, appId).catch(() => undefined);
}

export async function sideloadFile(file: File): Promise<PackageMeta> {
  const buf = await file.arrayBuffer();
  if (buf.byteLength > 1.6 * 1024 * 1024) throw new Error('Package is larger than 1.6 MB');
  const meta = await installPackageBytes(new Uint8Array(buf), 'sideload');
  useOS.setState((s) => ({ catalogTick: s.catalogTick + 1 }));
  return meta;
}

export async function publishPackageBytes(bytes: Uint8Array): Promise<{ id: string; name: string; version: string; created: boolean }> {
  const res = await api.publish(bytesToBase64(bytes));
  useOS.setState((s) => ({ catalogTick: s.catalogTick + 1 }));
  return { id: res.app.id, name: res.app.name, version: res.app.version, created: res.created };
}

export async function loadPackageHtml(appId: string): Promise<{ html: string; manifest: PackageMeta } | null> {
  const meta = useOS.getState().customApps[appId];
  if (!meta) return null;
  let stored = await getPackage(appId);
  if (!stored && meta.source === 'store') {
    // A fresh browser restores the installed-app list from the synced device state, but the package
    // bytes live in IndexedDB. Re-download them from the catalog and re-cache when the version and
    // checksum still match what was installed.
    try {
      const { bytes } = await api.packageBytes(appId);
      const parsed = await parseNyxPackage(bytes);
      if (parsed.manifest.version === meta.version && parsed.sha256 === meta.sha256) {
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        await putPackage({ appId, version: meta.version, sha256: parsed.sha256, bytes: buffer, installedAt: meta.installedAt });
        stored = await getPackage(appId);
      }
    } catch {
      /* offline or package no longer in catalog — caller shows the recovery screen */
    }
  }
  if (!stored) return null;
  const files = unzipSync(new Uint8Array(stored.bytes));
  const index = files['index.html'];
  if (!index) return null;
  return { html: strFromU8(index), manifest: meta };
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

export async function signOut(): Promise<void> {
  try {
    await api.logout();
  } catch {
    /* token may already be revoked */
  }
  clearLocalPersisted();
  try {
    localStorage.removeItem('nyxos.token');
  } catch {
    /* ignore */
  }
  try {
    await vfs.flushLocal();
  } catch {
    /* ignore */
  }
  location.reload();
}

// ---------------------------------------------------------------------------
// Kernel background services
// ---------------------------------------------------------------------------

let kernelStarted = false;

export function startKernel(): void {
  if (kernelStarted) return;
  kernelStarted = true;
  subscribeTheme();

  // Haptic + activity tracking
  const activity = () => touchActivity();
  window.addEventListener('pointerdown', activity, true);
  window.addEventListener('keydown', activity, true);

  // Battery simulation: drains while unplugged, charges when plugged in.
  let batteryTick = 0;
  setInterval(() => {
    const s = useOS.getState();
    if (s.poweredOff || !s.hydrated) return;
    batteryTick++;
    let level = s.batteryLevel;
    if (s.settings.charging) {
      if (batteryTick % 2 === 0 && level < 100) level = Math.min(100, level + 1);
    } else if (level > 0) {
      const cadence = s.settings.batterySaver ? 6 : 3;
      if (batteryTick % cadence === 0) level = Math.max(0, level - 1);
    }
    if (level !== s.batteryLevel) {
      useOS.setState({ batteryLevel: level, pushCount: s.pushCount + 1, ...(level === 0 && !s.settings.charging ? { screenOn: false, locked: true } : {}) });
    }
  }, 30_000);

  // Auto-lock
  setInterval(() => {
    const s = useOS.getState();
    if (!s.screenOn || s.locked || s.booting || s.poweredOff || s.settings.autoLockMinutes <= 0) return;
    if (Date.now() - lastActivity > s.settings.autoLockMinutes * 60_000) {
      sleepDevice();
    }
  }, 5_000);

  // Alarm checks (alarms are owned by the Clock app's container but fire system-wide)
  let lastMinuteKey = '';
  setInterval(() => {
    const s = useOS.getState();
    if (s.poweredOff || s.booting || !s.hydrated) return;
    const d = new Date();
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const dayKey = `${d.toDateString()} ${hhmm}`;
    if (dayKey === lastMinuteKey) return;
    lastMinuteKey = dayKey;
    const path = '/var/mobile/Containers/Data/Application/com.nyx.clock/Documents/alarms.json';
    const raw = vfs.readText(path);
    if (!raw) return;
    try {
      const alarms = JSON.parse(raw) as Array<{ id: string; time: string; label: string; enabled: boolean; days: number[]; lastFired?: string }>;
      let changed = false;
      for (const a of alarms) {
        if (!a.enabled || a.time !== hhmm) continue;
        if (a.days.length > 0 && !a.days.includes(d.getDay())) continue;
        if (a.lastFired === dayKey) continue;
        a.lastFired = dayKey;
        changed = true;
        notify({ appId: 'com.nyx.clock', title: 'Alarm', body: a.label || hhmm, sound: false, time: d.getTime() });
        playTone('alarm', s.settings.silent ? 0.2 : s.settings.volume);
        setTimeout(() => playTone('alarm', s.settings.silent ? 0.2 : s.settings.volume), 1400);
      }
      if (changed) vfs.writeText(path, JSON.stringify(alarms), 'application/json');
    } catch {
      /* malformed alarms file */
    }
  }, 1000);
}

/** One-time device seeding after sync, so freshly created devices start with content. */
export function markSeeded(): void {
  useOS.setState((s) => ({ seeded: true, pushCount: s.pushCount + 1 }));
}

export function defaultPersistedClone(): PersistedState {
  return { ...getPersistedSnapshot() };
}
