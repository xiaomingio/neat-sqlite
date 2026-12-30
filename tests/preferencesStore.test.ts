/*
Purpose: Verify OrcaPreferencesStore, VscodePreferencesStore, and pickGlobalPreferences behavior.
*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { pickGlobalPreferences } from '../src/webview/PreferencesStore';
import { createOrcaPreferencesStore, ORCA_PREFERENCES_STORAGE_KEY } from '../src/orca/OrcaPreferencesStore';
import { createVscodePreferencesStore } from '../src/vscode/VscodePreferencesStore';

test('pickGlobalPreferences extracts only defined global preference keys', () => {
  assert.equal(pickGlobalPreferences(null), null);
  assert.equal(pickGlobalPreferences(undefined), null);
  assert.equal(pickGlobalPreferences('string'), null);
  assert.equal(pickGlobalPreferences([1, 2, 3]), null);
  assert.equal(pickGlobalPreferences({ table: 'users', views: {}, sql: {} }), null);

  assert.deepEqual(
    pickGlobalPreferences({
      language: 'zh-CN',
      theme: 'dark',
      density: 'ultra',
      collapsed: true,
      sidebarWidth: 260,
      table: 'users',
      views: { users: { offset: 20 } },
      sql: { history: [] },
      search: { query: 'abc' },
    }),
    {
      language: 'zh-CN',
      theme: 'dark',
      density: 'ultra',
      collapsed: true,
      sidebarWidth: 260,
    },
  );

  assert.deepEqual(
    pickGlobalPreferences({ language: 'en', theme: undefined, table: 'orders' }),
    { language: 'en' },
  );
});

test('createOrcaPreferencesStore reads and writes via mocked storage', async () => {
  const calls: Array<{ op: 'get' | 'set'; key: string; value?: unknown }> = [];
  const data = new Map<string, unknown>();
  const mockStorage = {
    async get(key: string): Promise<unknown> {
      calls.push({ op: 'get', key });
      return data.has(key) ? data.get(key) : null;
    },
    async set(key: string, value: unknown): Promise<void> {
      calls.push({ op: 'set', key, value });
      data.set(key, value);
    },
  };

  const store = createOrcaPreferencesStore(ORCA_PREFERENCES_STORAGE_KEY, mockStorage);
  assert.equal(await store.load(), null);

  await store.save({ language: 'zh-CN', density: 'comfortable', collapsed: true, sidebarWidth: 240 });
  assert.deepEqual(await store.load(), {
    language: 'zh-CN',
    density: 'comfortable',
    collapsed: true,
    sidebarWidth: 240,
  });

  assert.equal(calls[0].op, 'get');
  assert.equal(calls[0].key, ORCA_PREFERENCES_STORAGE_KEY);
  assert.equal(calls[1].op, 'set');
  assert.equal(calls[1].key, ORCA_PREFERENCES_STORAGE_KEY);
});

test('createOrcaPreferencesStore handles missing keys, non-object values, and errors safely', async () => {
  const throwingStorage = {
    async get(): Promise<unknown> {
      throw new Error('storage read failed');
    },
    async set(): Promise<void> {
      throw new Error('storage write failed');
    },
  };

  const throwingStore = createOrcaPreferencesStore('prefs', throwingStorage);
  assert.equal(await throwingStore.load(), null);
  await assert.doesNotReject(() => throwingStore.save({ language: 'en' }));

  const invalidValueStorage = {
    async get(): Promise<unknown> {
      return ['not', 'an', 'object'];
    },
    async set(): Promise<void> {},
  };

  const invalidStore = createOrcaPreferencesStore('prefs', invalidValueStorage);
  assert.equal(await invalidStore.load(), null);

  const missingGlobalStore = createOrcaPreferencesStore('prefs');
  assert.equal(await missingGlobalStore.load(), null);
  await assert.doesNotReject(() => missingGlobalStore.save({ language: 'en' }));
});

test('createVscodePreferencesStore delegates to getState and setState', async () => {
  let state: unknown = undefined;
  const api = {
    getState: () => state,
    setState: (next: unknown) => { state = next; },
  };

  const store = createVscodePreferencesStore(api);
  assert.equal(await store.load(), null);

  await store.save({ language: 'zh-CN', theme: 'dark' });
  assert.deepEqual(state, { language: 'zh-CN', theme: 'dark' });
  assert.deepEqual(await store.load(), { language: 'zh-CN', theme: 'dark' });

  state = 'invalid';
  assert.equal(await store.load(), null);
});
