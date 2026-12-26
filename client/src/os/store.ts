import { create } from 'zustand';
import type {
  Appearance,
  OSNotification,
  PackageMeta,
  PermissionName,
  PermissionRequest,
  PermissionState,
  PersistedState,
  SecurityState,
  SettingsState,
  SyncState,
  Toast,
} from '../lib/types';
import { DEFAULT_MODEL, getModel } from '../lib/devices';

export const PERSIST_VERSION = 1;

export const BUILTIN_IDS = [
  'phone',
  'safari',
  'messages',
  'music',
  'camera',
  'photos',
  'weather',
  'clock',
  'calendar',
  'notes',
  'reminders',
  'calculator',
  'maps',
  'mail',
  'contacts',
  'files',
  'appstore',
  'settings',
] as const;

export const DEFAULT_DOCK = ['phone', 'safari', 'messages', 'music'];
export const DEFAULT_HOME = [
  'camera',
  'photos',
  'weather',
  'clock',
  'calendar',
  'notes',
  'reminders',
  'calculator',
  'maps',
  'mail',
  'contacts',
  'files',
  'appstore',
  'settings',
];

export function defaultSettings(): SettingsState {
  return {
    wallpaper: 'midnight',
    appearance: 'dark',
    wifi: true,
    bluetooth: true,
    cellular: true,
    airplane: false,
    wifiName: 'Nyx Home',
    batterySaver: false,
    brightness: 0.82,
    volume: 0.65,
    silent: false,
    timeFormat: '12',
    textSize: 'default',
    reduceMotion: false,
    locationServices: true,
    autoLockMinutes: 5,
    charging: false,
    dockApps: [...DEFAULT_DOCK],
    showBatteryPercent: true,
    haptics: true,
  };
}

export function defaultPersisted(): PersistedState {
  return {
    v: PERSIST_VERSION,
    savedAt: 0,
    deviceName: 'iPhone',
    model: DEFAULT_MODEL,
    settings: defaultSettings(),
    homeOrder: [...DEFAULT_HOME],
    customApps: {},
    permissions: {},
    notificationSettings: {},
    batteryLevel: 78,
    security: { passcodeEnabled: false, passcode: null },
    seeded: false,
  };
}

export type SheetState =
  | { kind: 'context'; appId: string }
  | { kind: 'confirm'; title: string; message: string; confirmLabel: string; destructive?: boolean; onConfirm: () => void }
  | { kind: 'power'; mode: 'shutdown' | 'restart' }
  | null;

export interface OSState {
  // ---- persisted slice ----
  deviceName: string;
  model: string;
  settings: SettingsState;
  homeOrder: string[];
  customApps: Record<string, PackageMeta>;
  permissions: Record<string, Record<string, PermissionState>>;
  notificationSettings: Record<string, boolean>;
  batteryLevel: number;
  security: SecurityState;
  seeded: boolean;

  // ---- runtime slice ----
  hydrated: boolean;
  bootCount: number;
  booting: boolean;
  bootProgress: number;
  locked: boolean;
  screenOn: boolean;
  poweredOff: boolean;
  currentApp: string | null;
  switcherOpen: boolean;
  controlCentreOpen: boolean;
  notificationCentreOpen: boolean;
  spotlightOpen: boolean;
  recents: string[];
  notifications: OSNotification[];
  toasts: Toast[];
  permissionPrompt: PermissionRequest | null;
  sheet: SheetState;
  sync: SyncState;
  pushCount: number;
  online: boolean;
  installJobs: Record<string, { status: 'downloading' | 'installing' | 'error'; error?: string; progress?: number }>;
  catalogTick: number;

  // ---- mutators ----
  patchPersisted: (patch: Partial<PersistedState>) => void;
  patchSettings: (patch: Partial<SettingsState>) => void;
  patchSecurity: (patch: Partial<SecurityState>) => void;
  hydrate: (p: PersistedState) => void;
  set: (patch: Partial<OSState>) => void;
  setSync: (patch: Partial<SyncState>) => void;
  setSheet: (sheet: SheetState) => void;
  pushNotification: (n: Omit<OSNotification, 'id' | 'time'> & { time?: number }) => void;
  removeNotification: (id: string) => void;
  clearNotifications: () => void;
  pushToast: (text: string, kind?: Toast['kind']) => void;
  dismissToast: (id: string) => void;
  resolvePermission: (ok: boolean) => void;
  openApp: (id: string) => void;
  closeApp: () => void;
  killApp: (id: string) => void;
  goHome: () => void;
  addCustomApp: (meta: PackageMeta) => void;
  removeCustomApp: (id: string) => void;
  setHomeOrder: (order: string[]) => void;
  moveAppToHome: (id: string) => void;
  removeFromHome: (id: string) => void;
}

export const useOS = create<OSState>((set, get) => ({
  ...defaultPersisted(),
  hydrated: false,
  bootCount: 0,
  booting: false,
  bootProgress: 0,
  locked: true,
  screenOn: true,
  poweredOff: false,
  currentApp: null,
  switcherOpen: false,
  controlCentreOpen: false,
  notificationCentreOpen: false,
  spotlightOpen: false,
  recents: [],
  notifications: [],
  toasts: [],
  permissionPrompt: null,
  sheet: null,
  sync: { status: 'idle', lastSyncAt: null, lastFsSyncAt: null, error: null, deviceId: null, revision: null, online: true },
  pushCount: 0,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  installJobs: {},
  catalogTick: 0,

  patchPersisted: (patch) => set((s) => ({ ...patch, pushCount: s.pushCount + 1 })),
  patchSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch }, pushCount: s.pushCount + 1 })),
  patchSecurity: (patch) => set((s) => ({ security: { ...s.security, ...patch }, pushCount: s.pushCount + 1 })),
  hydrate: (p) => {
    set({
      deviceName: p.deviceName || 'iPhone',
      model: getModel(p.model).id,
      settings: { ...defaultSettings(), ...(p.settings || {}) },
      homeOrder: Array.isArray(p.homeOrder) ? p.homeOrder.filter((x) => typeof x === 'string') : [...DEFAULT_HOME],
      customApps: p.customApps && typeof p.customApps === 'object' ? p.customApps : {},
      permissions: p.permissions && typeof p.permissions === 'object' ? p.permissions : {},
      notificationSettings: p.notificationSettings && typeof p.notificationSettings === 'object' ? p.notificationSettings : {},
      batteryLevel: typeof p.batteryLevel === 'number' ? Math.max(0, Math.min(100, Math.round(p.batteryLevel))) : 78,
      security: { ...({ passcodeEnabled: false, passcode: null } as SecurityState), ...(p.security || {}) },
      seeded: !!p.seeded,
      hydrated: true,
    });
  },
  set: (patch) => set(patch as OSState),
  setSync: (patch) => set((s) => ({ sync: { ...s.sync, ...patch } })),
  setSheet: (sheet) => set({ sheet }),
  pushNotification: (n) =>
    set((s) => {
      if (s.notificationSettings[n.appId] === false) return {} as Partial<OSState>;
      const item: OSNotification = { ...n, id: `n_${Math.random().toString(36).slice(2, 10)}`, time: n.time ?? Date.now() };
      return { notifications: [item, ...s.notifications].slice(0, 40) };
    }),
  removeNotification: (id) => set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),
  clearNotifications: () => set({ notifications: [] }),
  pushToast: (text, kind = 'info') =>
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id: `t_${Math.random().toString(36).slice(2, 8)}`, text, kind }] })),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  resolvePermission: (ok) => {
    const prompt = get().permissionPrompt;
    if (!prompt) return;
    set({ permissionPrompt: null });
    prompt.resolve(ok);
  },
  openApp: (id) =>
    set((s) => ({
      currentApp: id,
      switcherOpen: false,
      controlCentreOpen: false,
      notificationCentreOpen: false,
      spotlightOpen: false,
      recents: [id, ...s.recents.filter((r) => r !== id)].slice(0, 8),
      sheet: null,
    })),
  closeApp: () =>
    set((s) => ({
      currentApp: null,
      recents: s.currentApp ? [s.currentApp, ...s.recents.filter((r) => r !== s.currentApp)].slice(0, 8) : s.recents,
    })),
  killApp: (id) =>
    set((s) => ({
      recents: s.recents.filter((r) => r !== id),
      currentApp: s.currentApp === id ? null : s.currentApp,
    })),
  goHome: () => set({ currentApp: null, switcherOpen: false, controlCentreOpen: false, notificationCentreOpen: false, spotlightOpen: false, sheet: null }),
  addCustomApp: (meta) =>
    set((s) => {
      const customApps = { ...s.customApps, [meta.id]: meta };
      const homeOrder = s.homeOrder.includes(meta.id) ? s.homeOrder : [...s.homeOrder, meta.id];
      return { customApps, homeOrder, pushCount: s.pushCount + 1 };
    }),
  removeCustomApp: (id) =>
    set((s) => {
      const customApps = { ...s.customApps };
      delete customApps[id];
      const permissions = { ...s.permissions };
      delete permissions[id];
      return {
        customApps,
        permissions,
        homeOrder: s.homeOrder.filter((a) => a !== id),
        recents: s.recents.filter((a) => a !== id),
        currentApp: s.currentApp === id ? null : s.currentApp,
        pushCount: s.pushCount + 1,
      };
    }),
  setHomeOrder: (order) => set((s) => ({ homeOrder: order, pushCount: s.pushCount + 1 })),
  moveAppToHome: (id) =>
    set((s) => ({
      homeOrder: s.homeOrder.includes(id) ? s.homeOrder : [...s.homeOrder, id],
      pushCount: s.pushCount + 1,
    })),
  removeFromHome: (id) =>
    set((s) => ({ homeOrder: s.homeOrder.filter((a) => a !== id), pushCount: s.pushCount + 1 })),
}));

// ---- selectors / helpers ----

export function getPersistedSnapshot(): PersistedState {
  const s = useOS.getState();
  return {
    v: PERSIST_VERSION,
    savedAt: Date.now(),
    deviceName: s.deviceName,
    model: s.model,
    settings: s.settings,
    homeOrder: s.homeOrder,
    customApps: s.customApps,
    permissions: s.permissions,
    notificationSettings: s.notificationSettings,
    batteryLevel: s.batteryLevel,
    security: s.security,
    seeded: s.seeded,
  };
}

export function resolveAppearance(appearance: Appearance): 'light' | 'dark' {
  if (appearance === 'auto') {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'dark';
    }
  }
  return appearance;
}

export function permissionFor(appId: string, perm: PermissionName): PermissionState | 'prompt' {
  return useOS.getState().permissions[appId]?.[perm] || 'prompt';
}

export function allAppsOrdered(): string[] {
  const s = useOS.getState();
  return [...s.homeOrder.filter((id) => BUILTIN_IDS.includes(id as never) || s.customApps[id])];
}

export function isBuiltin(id: string): boolean {
  return (BUILTIN_IDS as readonly string[]).includes(id);
}

export function appDisplayName(id: string): string {
  if (BUILTIN_IDS.includes(id as never)) {
    return BUILTIN_NAMES[id] || id;
  }
  return useOS.getState().customApps[id]?.name || id;
}

export const BUILTIN_NAMES: Record<string, string> = {
  phone: 'Phone',
  safari: 'Safari',
  messages: 'Messages',
  music: 'Music',
  camera: 'Camera',
  photos: 'Photos',
  weather: 'Weather',
  clock: 'Clock',
  calendar: 'Calendar',
  notes: 'Notes',
  reminders: 'Reminders',
  calculator: 'Calculator',
  maps: 'Maps',
  mail: 'Mail',
  contacts: 'Contacts',
  files: 'Files',
  appstore: 'App Store',
  settings: 'Settings',
};
