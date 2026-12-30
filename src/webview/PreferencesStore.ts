/*
Purpose: Define the host-agnostic PreferencesStore interface and global preference keys shared across targets.
*/

export const GLOBAL_PREFERENCE_KEYS = ['language', 'theme', 'density', 'collapsed', 'sidebarWidth'] as const;

export type GlobalPreferenceKey = (typeof GLOBAL_PREFERENCE_KEYS)[number];

export interface PreferencesStore<T extends Record<string, unknown> = Record<string, unknown>> {
  load(): Promise<Partial<T> | null>;
  save(prefs: Partial<T>): Promise<void>;
}

export function pickGlobalPreferences<T extends Record<string, unknown> = Record<string, unknown>>(
  state: unknown,
): Partial<T> | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const record = state as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  let hasAny = false;
  for (const key of GLOBAL_PREFERENCE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined) {
      picked[key] = record[key];
      hasAny = true;
    }
  }
  return hasAny ? (picked as Partial<T>) : null;
}
