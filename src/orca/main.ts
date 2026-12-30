/*
Purpose: Orca custom editor entry point mounting neat-sqlite's SqliteEditor with theme sync.
*/
/// <reference path="/Applications/Orca.app/Contents/Resources/plugins/types/orca-frame.d.ts" />
import { SqliteEditor } from '../webview/SqliteEditor';
import { HostClient } from './HostClient';
import { createOrcaPreferencesStore } from './OrcaPreferencesStore';
import { initOrcaEnhancements } from './orcaEnhancements';

function syncThemeClass(scheme: 'light' | 'dark'): void {
  document.body.classList.remove('vscode-light', 'vscode-dark');
  document.body.classList.add(scheme === 'dark' ? 'vscode-dark' : 'vscode-light');
  document.documentElement.dataset.theme = scheme;
  document.documentElement.style.colorScheme = scheme;
}

function initialScheme(): 'light' | 'dark' {
  if (document.documentElement.classList.contains('dark')) return 'dark';
  if (document.documentElement.classList.contains('light')) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

syncThemeClass(initialScheme());

if (typeof window.orca !== 'undefined' && typeof window.orca.on === 'function') {
  window.orca.on('theme', theme => {
    syncThemeClass(theme.colorScheme);
  });
}

const root = document.getElementById('app');
if (root) {
  const preferencesStore = createOrcaPreferencesStore();
  const client = new HostClient(preferencesStore);
  void client.ready().then(() => {
    const editor = new SqliteEditor(root, client as unknown as ConstructorParameters<typeof SqliteEditor>[1]);
    initOrcaEnhancements(root);
    return editor.start();
  }).catch(error => {
    const message = error instanceof Error ? error.message : String(error);
    const banner = document.createElement('div');
    banner.style.padding = '16px';
    banner.style.color = 'var(--error, #b02a23)';
    banner.textContent = `Failed to open SQLite database: ${message}`;
    root.replaceChildren(banner);
  });
}
