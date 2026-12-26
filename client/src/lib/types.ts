export type Appearance = 'light' | 'dark' | 'auto';
export type PermissionName =
  | 'camera'
  | 'photos'
  | 'contacts'
  | 'calendar'
  | 'reminders'
  | 'notifications'
  | 'microphone'
  | 'location'
  | 'files'
  | 'clipboard'
  | 'motion';

export type PermissionState = 'granted' | 'denied';

export interface SettingsState {
  wallpaper: string;
  appearance: Appearance;
  wifi: boolean;
  bluetooth: boolean;
  cellular: boolean;
  airplane: boolean;
  wifiName: string;
  batterySaver: boolean;
  brightness: number;
  volume: number;
  silent: boolean;
  timeFormat: '12' | '24';
  textSize: 'small' | 'default' | 'large';
  reduceMotion: boolean;
  locationServices: boolean;
  autoLockMinutes: number;
  charging: boolean;
  dockApps: string[];
  showBatteryPercent: boolean;
  haptics: boolean;
}

export interface PackageMeta {
  id: string;
  name: string;
  version: string;
  build?: string | null;
  developer: string;
  category: string;
  tagline: string;
  description: string;
  accent: string;
  icon: string;
  permissions: PermissionName[];
  backgroundModes?: string[];
  sizeBytes: number;
  sha256: string;
  source: 'store' | 'sideload';
  installedAt: number;
  updatedAt: number;
}

export interface SecurityState {
  passcodeEnabled: boolean;
  passcode: string | null;
}

export interface PersistedState {
  v: number;
  savedAt: number;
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
}

export interface OSNotification {
  id: string;
  appId: string;
  title: string;
  body: string;
  time: number;
  sound?: boolean;
  tag?: string;
}

export interface Toast {
  id: string;
  text: string;
  kind?: 'info' | 'success' | 'error';
}

export interface PermissionRequest {
  appId: string;
  appName: string;
  icon?: string;
  permission: PermissionName;
  resolve: (ok: boolean) => void;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'unauthenticated';

export interface SyncState {
  status: SyncStatus;
  lastSyncAt: number | null;
  lastFsSyncAt: number | null;
  error: string | null;
  deviceId: string | null;
  revision: number | null;
  online: boolean;
}

export interface DeviceSummary {
  id: string;
  name: string;
  model: string;
  platformVersion: string;
  state: Partial<PersistedState>;
  revision: number;
  updatedAt: string;
  lastSyncAt?: string | null;
  lastBackupAt?: string | null;
}

export interface CatalogApp {
  id: string;
  name: string;
  version: string;
  build?: string | null;
  developer: string;
  category: string;
  tagline: string;
  description: string;
  icon: string;
  accent: string;
  screenshots: string[];
  permissions: PermissionName[];
  backgroundModes: string[];
  sizeBytes: number;
  sha256: string;
  source: string;
  manifest: Record<string, unknown>;
  publishedAt: string;
  updatedAt: string;
  downloads: number;
}

export interface VfsFile {
  path: string;
  type: 'file' | 'dir';
  mime: string | null;
  encoding: 'utf8' | 'base64' | null;
  content: string | null;
  size: number;
  updatedAt: number;
}

export interface VfsEntry {
  path: string;
  name: string;
  type: 'file' | 'dir';
  mime: string | null;
  size: number;
  updatedAt: number;
}
