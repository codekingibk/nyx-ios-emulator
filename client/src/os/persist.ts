import type { PersistedState } from '../lib/types';
import { getPersistedSnapshot } from './store';

const KEY = 'nyxos.persisted.v1';

export function loadLocalPersisted(): PersistedState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedState;
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalPersisted(p?: PersistedState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p || getPersistedSnapshot()));
  } catch {
    /* quota or blocked */
  }
}

export function clearLocalPersisted(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
