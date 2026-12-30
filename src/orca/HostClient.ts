/*
Purpose: Replace VS Code webview HostClient with an Orca sandboxed-ui custom editor transport backed by sql.js.
*/
/// <reference path="/Applications/Orca.app/Contents/Resources/plugins/types/orca-frame.d.ts" />
import { CsvImport } from '../CsvImport';
import type { Action, Result, Status } from '../protocol';
import { pickGlobalPreferences, type PreferencesStore } from '../webview/PreferencesStore';
import { BrowserSqliteDatabase } from './BrowserSqliteDatabase';

const VIEW_STATE_MAX_CHARS = 16384;
const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const MAX_CLIPBOARD_BYTES = 8 * 1024 * 1024;
const encoder = new TextEncoder();

function pickCsvFile(): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    let settled = false;
    const finish = (value?: string, error?: unknown) => {
      if (settled) return;
      settled = true;
      input.remove();
      if (error !== undefined) reject(error);
      else resolve(value);
    };
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) { finish(undefined); return; }
      if (file.size > MAX_IMPORT_BYTES) { finish(undefined, new Error('Import CSV files of at most 8 MiB.')); return; }
      void file.text().then(text => finish(text), error => finish(undefined, error));
    });
    input.addEventListener('cancel', () => finish(undefined));
    document.body.appendChild(input);
    input.click();
  });
}

async function saveFile(suggestedName: string, mimeType: string, data: string | ArrayBuffer): Promise<void> {
  if (window.orca?.files?.saveAs) {
    await window.orca.files.saveAs({ suggestedName, mimeType, data });
    return;
  }
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = suggestedName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class HostClient {
  private database?: BrowserSqliteDatabase;
  private version = 0;
  private readOnly = false;
  private readonly readyPromise: Promise<void>;
  private lastMemoryState: unknown;
  private lastBytes?: ArrayBuffer;
  private hydratedGlobalPrefs: Record<string, unknown> | null = null;
  private lastSavedGlobalPrefsJson?: string;

  onStatus?: (status: Status, external?: boolean) => void;
  onFlush?: () => Promise<void>;

  constructor(private readonly preferencesStore?: PreferencesStore<Record<string, unknown>>) {
    this.readyPromise = this.init();
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  private async init(): Promise<void> {
    const docApi = window.orca?.document;
    if (!docApi) throw new Error('Orca document API is unavailable in this frame.');
    const [initial, loadedPrefs] = await Promise.all([
      docApi.get(),
      this.preferencesStore ? this.preferencesStore.load() : Promise.resolve(null),
    ]);
    const globalPrefs = pickGlobalPreferences(loadedPrefs);
    if (globalPrefs) {
      this.hydratedGlobalPrefs = { ...globalPrefs };
      try {
        this.lastSavedGlobalPrefsJson = JSON.stringify(globalPrefs);
      } catch {
        // Ignore serialization errors for deduplication tracking.
      }
    }
    await this.loadDocument(initial.content.kind === 'bytes' ? initial.content.bytes : new ArrayBuffer(0), initial.version, initial.readOnly);

    docApi.onDidChange(doc => {
      if (doc.version === this.version) {
        if (doc.readOnly !== this.readOnly) {
          this.readOnly = doc.readOnly;
          this.database?.setReadOnly(doc.readOnly);
          this.emitStatus(true);
        }
        return;
      }
      const nextBytes = doc.content.kind === 'bytes' ? doc.content.bytes : new ArrayBuffer(0);
      void this.loadDocument(nextBytes, doc.version, doc.readOnly).then(() => this.emitStatus(true));
    });

    window.orca.on('editor.flush', async () => {
      if (this.onFlush) await this.onFlush();
      if (this.database && this.database.status().pending > 0 && !this.readOnly) {
        if (this.database.save()) {
          await this.commitBytes();
        }
      }
    });
  }

  private async loadDocument(bytes: ArrayBuffer, version: number, readOnly: boolean): Promise<void> {
    const next = await BrowserSqliteDatabase.open(bytes, readOnly);
    const previous = this.database;
    this.database = next;
    this.version = version;
    this.readOnly = readOnly;
    this.lastBytes = bytes;
    previous?.close();
  }

  private requireDb(): BrowserSqliteDatabase {
    if (!this.database) throw new Error('Database is still loading.');
    return this.database;
  }

  private emitStatus(external = false): void {
    if (this.database) this.onStatus?.(this.database.status(), external);
  }

  private async commitBytes(): Promise<void> {
    const db = this.requireDb();
    const docApi = window.orca?.document;
    if (!docApi) throw new Error('Orca document API is unavailable.');
    const bytes = db.exportBytes();
    await docApi.applyEdit({
      baseVersion: this.version,
      content: { kind: 'bytes', bytes },
    });
    this.lastBytes = bytes;
  }

  async request(action: Action): Promise<Result> {
    await this.readyPromise;
    const db = this.requireDb();
    const result: Omit<Result, 'status'> = {};

    switch (action.type) {
      case 'metadata':
        result.tables = db.metadata();
        break;
      case 'page':
        result.page = db.page(action.query);
        break;
      case 'count':
        result.count = db.count(action.query);
        break;
      case 'distinct':
        result.distinct = db.distinct(action.table, action.column);
        break;
      case 'edit':
        db.edit(action.edits);
        break;
      case 'undo':
        db.undo();
        break;
      case 'redo':
        db.redo();
        break;
      case 'discard':
        db.discard();
        db.refresh();
        result.tables = db.metadata();
        break;
      case 'save':
        if (db.save()) {
          await this.commitBytes();
        }
        result.tables = db.metadata();
        break;
      case 'refresh':
        db.refresh();
        result.tables = db.metadata();
        break;
      case 'foreignRecord':
        result.related = db.foreignRecord(action.table, action.key, action.foreignKey);
        break;
      case 'sqlCancel':
        db.sqlCancel();
        break;
      case 'sqlQuery':
        result.sql = db.sqlQuery(action.sql, action.limit);
        break;
      case 'sqlExport': {
        const text = db.sqlExport(action.sql, action.limit);
        await saveFile('query-results.csv', 'text/csv;charset=utf-8', text);
        break;
      }
      case 'sqlWrite':
        result.changes = db.sqlWrite(action.sql);
        await this.commitBytes();
        result.tables = db.metadata();
        break;
      case 'csvRead':
        result.text = await pickCsvFile();
        break;
      case 'csvPreview':
        result.csv = new CsvImport(action.text).preview();
        break;
      case 'csvImport':
        result.changes = db.csvImport(action.table, action.text, action.mapping, action.nullToken);
        break;
      case 'find':
      case 'replacePreview':
      case 'replaceApply':
        result.search = await db.search(action, action.type);
        break;
      case 'replaceOne':
        ({ changes: result.changes, snapshot: result.snapshot } = db.replaceOne(action));
        break;
      case 'searchLocate':
        result.located = db.searchLocate(action.token, action.key, action.column, action.limit);
        break;
      case 'maintenance':
        result.report = db.maintenance(action.operation);
        if (action.operation === 'vacuum') {
          await this.commitBytes();
          result.tables = db.metadata();
        }
        break;
      case 'export': {
        const text = db.exportCsv(action.query);
        const safeName = action.query.table.replace(/[^a-zA-Z0-9._-]+/g, '_') || 'export';
        await saveFile(`${safeName}.csv`, 'text/csv;charset=utf-8', text);
        break;
      }
      case 'backup': {
        const bytes = db.exportBytes();
        await saveFile('database-backup.sqlite', 'application/x-sqlite3', bytes);
        break;
      }
      case 'clipboardRead':
        result.text = await navigator.clipboard.readText();
        break;
      case 'clipboardWrite':
        if (typeof action.text !== 'string' || encoder.encode(action.text).byteLength > MAX_CLIPBOARD_BYTES) {
          throw new Error('Clipboard data exceeds 8 MiB.');
        }
        await navigator.clipboard.writeText(action.text);
        break;
      default:
        throw new Error('Unsupported editor operation.');
    }

    const full: Result = { ...result, status: db.status() };
    this.onStatus?.(full.status);
    return full;
  }

  getState<T>(): T | undefined {
    const docApi = window.orca?.document;
    let tabState: unknown = this.lastMemoryState;
    if (docApi && 'getViewState' in docApi) {
      const value = docApi.getViewState();
      if (value !== null && value !== undefined) tabState = value;
    }
    const base = tabState && typeof tabState === 'object' && !Array.isArray(tabState)
      ? (tabState as Record<string, unknown>)
      : undefined;
    if (!base && !this.hydratedGlobalPrefs) return tabState as T | undefined;
    return {
      ...(base ?? {}),
      ...(this.hydratedGlobalPrefs ?? {}),
    } as T;
  }

  setState(state: unknown): void {
    this.lastMemoryState = state;
    const docApi = window.orca?.document;
    if (docApi && 'setViewState' in docApi) {
      try {
        const serialized = JSON.stringify(state);
        if (serialized && serialized.length <= VIEW_STATE_MAX_CHARS) {
          docApi.setViewState(JSON.parse(serialized));
        }
      } catch {
        // Ignore view state serialization/size errors.
      }
    }
    const globalPrefs = pickGlobalPreferences(state);
    if (globalPrefs && this.preferencesStore) {
      this.hydratedGlobalPrefs = { ...globalPrefs };
      let serializedGlobal: string | undefined;
      try {
        serializedGlobal = JSON.stringify(globalPrefs);
      } catch {
        return;
      }
      if (serializedGlobal && serializedGlobal !== this.lastSavedGlobalPrefsJson) {
        this.lastSavedGlobalPrefsJson = serializedGlobal;
        void this.preferencesStore.save(globalPrefs);
      }
    }
  }
}
