import type { CatalogApp, DeviceSummary, PersistedState, VfsFile } from './types';

const TOKEN_KEY = 'nyxos.token';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked */
  }
}

interface RequestOpts {
  method?: string;
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  raw?: boolean;
}

async function request<T>(path: string, opts: RequestOpts = {}): Promise<T> {
  const { method = 'GET', body, auth = true, signal, timeoutMs = 20_000, raw = false } = opts;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      cache: 'no-store',
    });
  } catch (err) {
    clearTimeout(timer);
    const aborted = (err as Error)?.name === 'AbortError';
    throw new ApiError(0, aborted ? 'timeout' : 'network_error', aborted ? 'The server took too long to respond.' : 'Network unavailable');
  }
  clearTimeout(timer);
  if (raw) {
    if (!res.ok) throw await toError(res);
    return res as unknown as T;
  }
  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, e?.code || 'http_error', e?.message || `Request failed (${res.status})`, e?.details);
  }
  return data as T;
}

async function toError(res: Response): Promise<ApiError> {
  let code = 'http_error';
  let message = `Request failed (${res.status})`;
  let details: unknown;
  try {
    const data = (await res.json()) as { error?: { code?: string; message?: string; details?: unknown } };
    if (data?.error) {
      code = data.error.code || code;
      message = data.error.message || message;
      details = data.error.details;
    }
  } catch {
    /* ignore */
  }
  return new ApiError(res.status, code, message, details);
}

export interface SessionInfo {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  current: boolean;
}

export interface WeatherResponse {
  source: string;
  fetchedAt: string;
  forecast: {
    latitude: number;
    longitude: number;
    timezone: string;
    current: {
      time: string;
      temperature_2m: number;
      relative_humidity_2m: number;
      apparent_temperature: number;
      is_day: number;
      precipitation: number;
      weather_code: number;
      wind_speed_10m: number;
      pressure_msl: number;
    };
    hourly: {
      time: string[];
      temperature_2m: number[];
      weather_code: number[];
      precipitation_probability: number[];
    };
    daily: {
      time: string[];
      weather_code: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      sunrise: string[];
      sunset: string[];
      precipitation_probability_max: number[];
      uv_index_max: number[];
    };
  };
}

export interface GeoResult {
  name: string;
  country?: string;
  countryCode?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
  population?: number;
}

export interface SystemStatus {
  db: string;
  persistence: string;
  snapshot: {
    enabled: boolean;
    pending: boolean;
    snapshots: number;
    lastSnapshotAt: string | null;
    lastSnapshotBytes: number | null;
    lastAttemptAt: string | null;
    lastError: string | null;
    restoredAt: string | null;
    restoredRows: number | null;
  };
  jobs: Record<string, number>;
  counts: { devices: number; apps: number; installations: number };
  serverTime: string;
  uptimeSeconds: number;
}

export interface FsRemoteFile {
  path: string;
  type: 'file' | 'dir';
  mime: string | null;
  encoding: 'utf8' | 'base64' | null;
  content?: string | null;
  size: number;
  updatedAt: number;
  deleted: boolean;
}

export const api = {
  health: () => request<{ ok: boolean; persistence: string; db: string }>('/health', { auth: false }),
  login: (passcode: string) =>
    request<{ token: string; user: { id: string; name: string }; session: { id: string } }>('/auth/login', {
      method: 'POST',
      body: { passcode },
      auth: false,
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  me: () =>
    request<{ user: { id: string; name: string }; session: { sessionId: string }; activeSessions: number; serverTime: string }>('/auth/me'),
  sessions: () => request<{ sessions: SessionInfo[] }>('/auth/sessions'),
  revokeSession: (id: string) => request<{ ok: boolean; revokedCurrent: boolean }>(`/auth/sessions/${id}`, { method: 'DELETE' }),
  proxyToken: () => request<{ token: string; expiresInSeconds: number }>('/auth/proxy/token', { method: 'POST' }),

  listDevices: () => request<{ devices: Array<Omit<DeviceSummary, 'state'> > }>('/devices'),
  createDevice: (body: { name: string; model: string; platformVersion?: string; state: Partial<PersistedState> }) =>
    request<{ device: DeviceSummary }>('/devices', { method: 'POST', body }),
  getDevice: (id: string) => request<{ device: DeviceSummary }>(`/devices/${id}`),
  putState: (id: string, state: Partial<PersistedState>, baseRevision?: number) =>
    request<{ revision: number; updatedAt: string }>(`/devices/${id}/state`, {
      method: 'PUT',
      body: { state, baseRevision },
    }),
  renameDevice: (id: string, body: { name?: string; model?: string }) =>
    request<{ ok: boolean; name: string; model: string }>(`/devices/${id}`, { method: 'PATCH', body }),
  deleteDevice: (id: string) => request<{ ok: boolean }>(`/devices/${id}`, { method: 'DELETE' }),
  backup: (id: string) => request<{ jobId: string; status: string }>(`/devices/${id}/backup`, { method: 'POST' }),
  jobs: (id: string) => request<{ jobs: Array<Record<string, unknown>> }>(`/devices/${id}/jobs`),
  installations: (id: string) => request<{ installations: Array<{ appId: string; version: string; source: string; installedAt: string }> }>(`/devices/${id}/installations`),
  addInstallation: (id: string, body: { appId: string; version: string; source?: 'store' | 'sideload' | 'builtin' }) =>
    request<{ ok: boolean }>(`/devices/${id}/installations`, { method: 'POST', body }),
  removeInstallation: (id: string, appId: string) =>
    request<{ ok: boolean; removed: boolean }>(`/devices/${id}/installations/${encodeURIComponent(appId)}`, { method: 'DELETE' }),

  fsList: (id: string, since = 0) => request<{ serverTime: number; quotaBytes: number; usage: { bytes: number; files: number }; files: FsRemoteFile[] }>(`/devices/${id}/fs?since=${since}`),
  fsSync: (
    id: string,
    body: {
      upserts: Array<{ path: string; type: 'file' | 'dir'; mime?: string | null; encoding?: 'utf8' | 'base64' | null; content?: string | null; updatedAt: number }>;
      deletes: Array<{ path: string; updatedAt: number }>;
    },
  ) => request<{ ok: boolean; serverTime: number; applied: number; deleted: number; usageBytes: number }>(`/devices/${id}/fs/sync`, { method: 'POST', body }),

  apps: () => request<{ apps: CatalogApp[] }>('/apps'),
  app: (id: string) => request<{ app: CatalogApp }>(`/apps/${encodeURIComponent(id)}`),
  packageBytes: async (id: string): Promise<{ bytes: Uint8Array; sha256: string | null }> => {
    const res = await request<Response>(`/apps/${encodeURIComponent(id)}/package`, { raw: true, timeoutMs: 40_000 });
    const buf = await res.arrayBuffer();
    return { bytes: new Uint8Array(buf), sha256: res.headers.get('X-Package-Sha256') };
  },
  publish: (packageBase64: string) => request<{ app: CatalogApp; created: boolean }>('/apps/publish', { method: 'POST', body: { packageBase64 } }),

  weather: (lat: number, lon: number) => request<WeatherResponse>(`/weather?lat=${lat}&lon=${lon}`),
  geoSearch: (q: string) => request<{ results: GeoResult[] }>(`/geo/search?q=${encodeURIComponent(q)}`),
  reverse: (lat: number, lon: number) => request<{ name: string; address: Record<string, string> }>(`/reverse?lat=${lat}&lon=${lon}`),

  systemStatus: () => request<SystemStatus>('/system/status'),
  snapshot: () => request<{ ok: boolean; snapshot: SystemStatus['snapshot'] }>('/system/snapshot', { method: 'POST', timeoutMs: 45_000 }),
};
