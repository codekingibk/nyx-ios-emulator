import { api, ApiError, getToken, setToken } from '../lib/api';
import type { PersistedState } from '../lib/types';
import { bootDevice, formatError, startKernel } from './os';
import { clearLocalPersisted, loadLocalPersisted, saveLocalPersisted } from './persist';
import { seedVfs } from './seed';
import { vfs } from './VFS';
import { defaultPersisted, getPersistedSnapshot, useOS } from './store';

let initialized = false;
let bootstrapped = false;
let bootstrapping: Promise<void> | null = null;

let localSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let fsTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = 3000;

let pushInFlight: Promise<void> | null = null;
let pushQueued = false;
let fsInFlight: Promise<void> | null = null;
let lastObservedPushCount = -1;

function isNetworkError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 0 || err.status >= 500);
}

function handleUnauthorized(): void {
  setToken(null);
  bootstrapped = false;
  useOS.getState().setSync({ status: 'unauthenticated', error: 'Your session expired. Sign in again.', deviceId: null, revision: null });
  useOS.setState({ locked: true, screenOn: true, controlCentreOpen: false, notificationCentreOpen: false, spotlightOpen: false, switcherOpen: false, sheet: null, permissionPrompt: null, booting: false });
}

function setLocalSnapshot(p: PersistedState): void {
  useOS.getState().hydrate(p);
  saveLocalPersisted(p);
}

function scheduleLocalSave(): void {
  if (localSaveTimer) clearTimeout(localSaveTimer);
  localSaveTimer = setTimeout(() => {
    localSaveTimer = null;
    saveLocalPersisted(getPersistedSnapshot());
  }, 200);
}

export function schedulePush(delay = 1200): void {
  if (!bootstrapped) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushStateNow();
  }, delay);
}

export function scheduleFsSync(delay = 2500): void {
  if (!bootstrapped) return;
  if (fsTimer) clearTimeout(fsTimer);
  fsTimer = setTimeout(() => {
    fsTimer = null;
    void syncFsNow();
  }, delay);
}

function scheduleRetry(fn: () => void, delay = retryDelay): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    fn();
  }, delay);
  retryDelay = Math.min(retryDelay * 2, 30_000);
}

export async function pushStateNow(): Promise<void> {
  if (!bootstrapped) return;
  if (pushInFlight) {
    pushQueued = true;
    return pushInFlight;
  }
  const sync = useOS.getState().sync;
  const deviceId = sync.deviceId;
  if (!deviceId) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    useOS.getState().setSync({ status: 'offline', online: false });
    return;
  }
  const run = (async () => {
    useOS.getState().setSync({ status: 'syncing', error: null });
    const snapshot = getPersistedSnapshot();
    try {
      const res = await api.putState(deviceId, snapshot, sync.revision ?? undefined);
      retryDelay = 3000;
      useOS.getState().setSync({ status: 'synced', revision: res.revision, lastSyncAt: Date.now(), error: null, online: true });
      lastObservedPushCount = useOS.getState().pushCount;
      saveLocalPersisted(snapshot);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        const details = (err.details || {}) as { currentRevision?: number; state?: Partial<PersistedState> };
        const serverState = details.state || {};
        const currentRevision = details.currentRevision;
        const serverSavedAt = Number((serverState as PersistedState).savedAt || 0);
        const localSavedAt = Number(snapshot.savedAt || 0);
        if (currentRevision && serverSavedAt <= localSavedAt) {
          // Local is newer (or equal): adopt server revision and overwrite once.
          useOS.getState().setSync({ revision: currentRevision, status: 'syncing' });
          try {
            const res = await api.putState(deviceId, snapshot, currentRevision);
            useOS.getState().setSync({ status: 'synced', revision: res.revision, lastSyncAt: Date.now(), error: null });
            lastObservedPushCount = useOS.getState().pushCount;
          } catch (err2) {
            if (err2 instanceof ApiError && err2.status === 401) return handleUnauthorized();
            useOS.getState().setSync({ status: isNetworkError(err2) ? 'offline' : 'error', error: formatError(err2) });
            scheduleRetry(() => void pushStateNow());
          }
        } else {
          // Server has newer state (another tab/device): adopt it.
          const hydrated: PersistedState = { ...defaultPersisted(), ...serverState } as PersistedState;
          setLocalSnapshot(hydrated);
          useOS.getState().setSync({ status: 'synced', revision: currentRevision ?? sync.revision, lastSyncAt: Date.now(), error: null });
          lastObservedPushCount = useOS.getState().pushCount;
          useOS.getState().pushToast('Synced newer state from the server', 'info');
        }
        return;
      }
      useOS.getState().setSync({ status: isNetworkError(err) ? 'offline' : 'error', error: formatError(err) });
      scheduleRetry(() => void pushStateNow());
    }
  })();
  pushInFlight = run.finally(() => {
    pushInFlight = null;
    if (pushQueued) {
      pushQueued = false;
      schedulePush(400);
    }
  });
  await pushInFlight;
}

export async function syncFsNow(): Promise<void> {
  if (!bootstrapped) return;
  const sync = useOS.getState().sync;
  if (!sync.deviceId) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (fsInFlight) {
    return fsInFlight;
  }
  const deviceId = sync.deviceId;
  const run = (async () => {
    try {
      const res = await vfs.sync(deviceId);
      useOS.getState().setSync({ lastFsSyncAt: Date.now(), ...(useOS.getState().sync.status === 'offline' ? { status: 'synced', online: true, error: null } : {}) });
      if (res.pushed > 0 || res.pulled > 0) {
        lastObservedPushCount = useOS.getState().pushCount;
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      if (isNetworkError(err)) useOS.getState().setSync({ status: 'offline' });
      scheduleRetry(() => void syncFsNow());
    }
  })();
  fsInFlight = run.finally(() => {
    fsInFlight = null;
  });
  await fsInFlight;
}

/** Explicit "Sync now" used by Settings → Sync & Backup. */
export async function syncNow(): Promise<void> {
  await pushStateNow();
  await syncFsNow();
}

async function bootstrap(): Promise<void> {
  if (bootstrapping) return bootstrapping;
  bootstrapping = (async () => {
    const local = loadLocalPersisted();
    if (local && !useOS.getState().hydrated) {
      useOS.getState().hydrate(local);
    } else if (!useOS.getState().hydrated) {
      useOS.getState().hydrate(defaultPersisted());
    }
    useOS.setState({ hydrated: true });
    await vfs.ready;

    const token = getToken();
    if (!token) {
      bootstrapped = false;
      useOS.getState().setSync({ status: 'unauthenticated', online: navigator.onLine });
      return;
    }

    try {
      await api.me();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      // Backend unreachable: keep the local device usable offline if we have local data.
      bootstrapped = false;
      useOS.getState().setSync({ status: 'offline', online: false, error: formatError(err) });
      if (local) {
        bootDevice();
      } else {
        useOS.setState({ hydrated: true, locked: true });
      }
      scheduleRetry(() => void bootstrap(), 6000);
      return;
    }

    try {
      const list = await api.listDevices();
      let deviceId: string;
      let revision: number;
      let serverState: Partial<PersistedState> = {};
      if (list.devices.length === 0) {
        const state = getPersistedSnapshot();
        const created = await api.createDevice({ name: 'iPhone', model: state.model, state });
        deviceId = created.device.id;
        revision = created.device.revision;
        serverState = created.device.state;
      } else {
        // Prefer the already-linked device id when present locally, else the most recently updated one.
        const known = useOS.getState().sync.deviceId;
        const picked = list.devices.find((d) => d.id === known) || list.devices[0];
        const full = await api.getDevice(picked.id);
        deviceId = full.device.id;
        revision = full.device.revision;
        serverState = full.device.state || {};
      }
      useOS.getState().setSync({ deviceId, revision, status: 'syncing', error: null, online: true });

      const serverSavedAt = Number((serverState as PersistedState).savedAt || 0);
      const localNow = loadLocalPersisted();
      const localSavedAt = Number(localNow?.savedAt || 0);
      const serverHasData = serverSavedAt > 0;

      if (serverHasData && (!localNow || serverSavedAt > localSavedAt)) {
        const merged: PersistedState = { ...defaultPersisted(), ...serverState } as PersistedState;
        setLocalSnapshot(merged);
      } else if (localNow && localSavedAt > serverSavedAt) {
        // Local is newer (edited while offline): keep it; the push below sends it.
        useOS.getState().hydrate(localNow);
      }

      bootstrapped = true;

      // Virtual filesystem: pull remote first on a fresh browser, seed if the device is brand new, then sync.
      if (vfs.isEmpty()) {
        try {
          await vfs.fullPull(deviceId);
        } catch {
          /* pull failed; sync below will retry */
        }
      }
      const welcome = vfs.exists('/var/mobile/Documents/Welcome.txt');
      if (!welcome && !useOS.getState().seeded) {
        seedVfs();
        useOS.setState((s) => ({ seeded: true, pushCount: s.pushCount + 1 }));
      }

      try {
        await vfs.sync(deviceId);
        useOS.getState().setSync({ lastFsSyncAt: Date.now() });
      } catch (err) {
        if (isNetworkError(err)) useOS.getState().setSync({ status: 'offline' });
      }

      // Push the current state so the server converges.
      await pushStateNow();

      bootDevice();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      bootstrapped = false;
      useOS.getState().setSync({ status: 'offline', error: formatError(err), online: navigator.onLine });
      if (useOS.getState().hydrated) bootDevice();
      scheduleRetry(() => void bootstrap(), 6000);
    }
  })();
  try {
    await bootstrapping;
  } finally {
    bootstrapping = null;
  }
}

export async function login(passcode: string): Promise<void> {
  const res = await api.login(passcode);
  setToken(res.token);
  retryDelay = 3000;
  await bootstrap();
}

export function retryBootstrap(): void {
  if (!bootstrapped && getToken()) {
    scheduleRetry(() => void bootstrap(), 300);
  }
}

export function initSync(): void {
  if (initialized) return;
  initialized = true;
  startKernel();

  // Persist to localStorage + push to backend whenever persisted state changes.
  useOS.subscribe((s, prev) => {
    if (s.pushCount !== prev.pushCount) {
      scheduleLocalSave();
      if (s.pushCount !== lastObservedPushCount) schedulePush(1300);
    }
    if (s.online !== prev.online) {
      /* keep */
    }
  });

  // Sync VFS changes shortly after they happen (only while signed in).
  vfs.subscribe(() => {
    if (bootstrapped) scheduleFsSync();
  });

  window.addEventListener('online', () => {
    useOS.setState({ online: true });
    if (bootstrapped) {
      useOS.getState().setSync({ online: true });
      schedulePush(200);
      scheduleFsSync(300);
    } else {
      retryBootstrap();
    }
  });
  window.addEventListener('offline', () => {
    useOS.setState({ online: false });
    if (bootstrapped) useOS.getState().setSync({ status: 'offline', online: false });
  });

  // Heartbeat: catches missed pushes and retries offline sessions.
  setInterval(() => {
    if (!bootstrapped) {
      if (getToken() && navigator.onLine) retryBootstrap();
      return;
    }
    const s = useOS.getState();
    if (!navigator.onLine) return;
    if (s.pushCount !== lastObservedPushCount) void pushStateNow();
    if (vfs.pendingCount() > 0) void syncFsNow();
  }, 15_000);

  void bootstrap();
}

export { clearLocalPersisted };
