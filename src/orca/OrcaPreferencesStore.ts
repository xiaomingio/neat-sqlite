/*
Purpose: Persist global plugin preferences in Orca via window.orca.storage (`storage:own`).
*/
/// <reference path="/Applications/Orca.app/Contents/Resources/plugins/types/orca-frame.d.ts" />
import type { PreferencesStore } from '../webview/PreferencesStore';

export type OrcaStorageLike = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
};

export const ORCA_PREFERENCES_STORAGE_KEY = 'neat-sqlite.preferences';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getDefaultStorage(): OrcaStorageLike | undefined {
  if (typeof window === 'undefined') return undefined;
  const storage = window.orca?.storage;
  if (!storage || typeof storage.get !== 'function' || typeof storage.set !== 'function') return undefined;
  return storage as OrcaStorageLike;
}

export function createOrcaPreferencesStore<T extends Record<string, unknown> = Record<string, unknown>>(
  key: string = ORCA_PREFERENCES_STORAGE_KEY,
  storage?: OrcaStorageLike,
): PreferencesStore<T> {
  return {
    async load(): Promise<Partial<T> | null> {
      const target = storage ?? getDefaultStorage();
      if (!target) return null;
      try {
        const value = await target.get(key);
        return isPlainObject(value) ? (value as Partial<T>) : null;
      } catch {
        return null;
      }
    },
    async save(prefs: Partial<T>): Promise<void> {
      const target = storage ?? getDefaultStorage();
      if (!target) return;
      try {
        await target.set(key, prefs);
      } catch {
        // Ignore storage write failures (e.g. capability absent or quota exceeded).
      }
    },
  };
}
