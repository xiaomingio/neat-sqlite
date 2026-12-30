/*
Purpose: Persist editor preferences via VS Code webview state (`getState` / `setState`).
*/
import type { PreferencesStore } from '../webview/PreferencesStore';

export type VscodeStateApi = {
  getState(): unknown;
  setState(state: unknown): void;
};

export function createVscodePreferencesStore<T extends Record<string, unknown> = Record<string, unknown>>(
  api: VscodeStateApi,
): PreferencesStore<T> {
  return {
    async load(): Promise<Partial<T> | null> {
      const value = api.getState();
      return value && typeof value === 'object' && !Array.isArray(value) ? (value as Partial<T>) : null;
    },
    async save(prefs: Partial<T>): Promise<void> {
      api.setState(prefs);
    },
  };
}
