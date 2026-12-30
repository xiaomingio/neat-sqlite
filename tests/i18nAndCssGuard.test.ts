/*
Purpose: Guard bilingual i18n completeness and neat- CSS class prefix conventions.
*/
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const webviewDir = join(process.cwd(), 'src/webview');
const cssFiles = ['src/webview/style.css', 'src/orca/orca-theme.css'];

// Explicit allowlist of legacy base classes, modifier states, and host/theme classes.
// Third-party CodeMirror (.cm-*) and VS Code host (.vscode-*) prefixes are permitted automatically.
const LEGACY_CSS_CLASS_ALLOWLIST = new Set([
  'active', 'applied', 'axis-selected', 'checkbox-field', 'chooser-list',
  'column-dragging', 'column-filter-button', 'column-filter-panel', 'column-heading',
  'column-meta', 'column-name', 'column-pk', 'column-resize', 'column-type',
  'command-menu', 'context-bar', 'corner', 'csv-import', 'csv-mapping', 'csv-mappings',
  'csv-preview', 'current-table', 'dark', 'data-grid', 'deleted', 'dialog-body',
  'dialog-error', 'dialog-hint', 'docked-bottom', 'dragging', 'drop-after',
  'drop-before', 'editor-dialog', 'empty-note', 'empty-state', 'expanded',
  'filter-actions', 'filter-controls', 'filter-error', 'filter-field',
  'filter-heading', 'filter-note', 'filter-value', 'filter-value-actions',
  'filter-value-list', 'filtered', 'guide-arrow', 'guide-body', 'guide-heading',
  'guide-panel', 'guide-progress', 'guide-spotlight', 'icon', 'icon-button',
  'language-submenu', 'light', 'line-break', 'list-group', 'main',
  'maintenance-report', 'menu-button', 'menu-choice', 'modified', 'muted', 'notice',
  'pagination', 'pending-dot', 'pending-status', 'pinned', 'primary', 'query-actions',
  'query-error', 'query-library', 'query-result-table', 'query-status', 'quick-guide',
  'read-only-note', 'record-fields', 'replace-mode', 'row-number', 'row-status',
  'selected', 'selection-bottom', 'selection-left', 'selection-right',
  'selection-status', 'selection-top', 'shortcut', 'sidebar', 'sidebar-heading',
  'sidebar-splitter', 'sort-column', 'sort-direction', 'sort-item', 'sort-list',
  'sort-panel', 'sort-position', 'special-value', 'sql-editor', 'sql-preview',
  'sql-results', 'sql-viewport', 'sql-workspace', 'sqlite-editor', 'status-spacer',
  'statusbar', 'structure', 'structure-action', 'structure-list', 'structure-table',
  'submenu-arrow', 'tab', 'table-actions', 'table-chooser', 'table-dropdown',
  'table-icon', 'table-item', 'table-list', 'table-name', 'table-search', 'tabs',
  'tool-actions', 'tool-field', 'tool-fields', 'toolbar', 'toolbar-hint',
  'undo-button', 'value-field', 'value-label', 'value-type', 'viewport', 'warning',
  'workspace',
]);

function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]!))].sort();
}

function loadChineseDictionary(): Map<string, string> {
  const localePath = join(webviewDir, 'Locale.ts');
  const sf = ts.createSourceFile(localePath, readFileSync(localePath, 'utf8'), ts.ScriptTarget.ESNext, true);
  const dict = new Map<string, string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText() === 'chinese' &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const prop of node.initializer.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const key = ts.isStringLiteral(prop.name) || ts.isNoSubstitutionTemplateLiteral(prop.name)
          ? prop.name.text
          : ts.isIdentifier(prop.name)
            ? prop.name.text
            : null;
        const val = ts.isStringLiteral(prop.initializer) || ts.isNoSubstitutionTemplateLiteral(prop.initializer)
          ? prop.initializer.text
          : null;
        if (key !== null && val !== null) dict.set(key, val);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return dict;
}

function collectUsedTranslationKeys(): Set<string> {
  const keys = new Set<string>();
  for (const file of readdirSync(webviewDir)) {
    if (!file.endsWith('.ts') || file === 'Locale.ts') continue;
    const full = join(webviewDir, file);
    const sf = ts.createSourceFile(full, readFileSync(full, 'utf8'), ts.ScriptTarget.ESNext, true);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.arguments.length >= 1) {
        const expr = node.expression;
        const isTranslateCall =
          (ts.isIdentifier(expr) && expr.text === 't') ||
          (ts.isPropertyAccessExpression(expr) &&
            expr.name.text === 't' &&
            (expr.expression.kind === ts.SyntaxKind.ThisKeyword ||
              (ts.isIdentifier(expr.expression) && expr.expression.text === 'locale') ||
              (ts.isPropertyAccessExpression(expr.expression) && expr.expression.name.text === 'locale')));
        const arg = node.arguments[0]!;
        if (isTranslateCall && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) {
          keys.add(arg.text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return keys;
}

function collectCssClasses(filePath: string): Set<string> {
  const classes = new Set<string>();
  const raw = readFileSync(filePath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const scan = (css: string): void => {
    let idx = 0;
    while (idx < css.length) {
      const open = css.indexOf('{', idx);
      if (open === -1) break;
      const prelude = css.slice(idx, open).trim();
      let depth = 1;
      let cursor = open + 1;
      while (cursor < css.length && depth > 0) {
        if (css[cursor] === '{') depth += 1;
        else if (css[cursor] === '}') depth -= 1;
        cursor += 1;
      }
      const body = css.slice(open + 1, cursor - 1);
      if (prelude.startsWith('@media') || prelude.startsWith('@supports') || prelude.startsWith('@container')) {
        scan(body);
      } else if (!prelude.startsWith('@')) {
        const cleaned = prelude.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
        for (const match of cleaned.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
          classes.add(match[1]!);
        }
      }
      idx = cursor;
    }
  };
  scan(raw);
  return classes;
}

test('all literal translation keys in src/webview exist in Locale.ts with matching placeholders', () => {
  const dict = loadChineseDictionary();
  assert.ok(dict.size > 0, 'Chinese dictionary must not be empty');
  const used = collectUsedTranslationKeys();
  assert.ok(used.size > 0, 'Expected translation key call sites in src/webview/*.ts');

  const missing: string[] = [];
  const empty: string[] = [];
  const mismatches: string[] = [];

  for (const key of [...used].sort()) {
    if (!dict.has(key)) {
      missing.push(key);
      continue;
    }
    const translated = dict.get(key)!;
    if (!translated.trim()) {
      empty.push(key);
      continue;
    }
    const sourcePlaceholders = placeholders(key);
    const targetPlaceholders = placeholders(translated);
    if (sourcePlaceholders.join(',') !== targetPlaceholders.join(',')) {
      mismatches.push(`${key} (expected {${sourcePlaceholders.join(', ')}}, got {${targetPlaceholders.join(', ')}})`);
    }
  }

  assert.deepEqual(missing, [], `Missing Chinese translations: ${missing.join(' | ')}`);
  assert.deepEqual(empty, [], `Empty Chinese translations: ${empty.join(' | ')}`);
  assert.deepEqual(mismatches, [], `Placeholder mismatches: ${mismatches.join(' | ')}`);
});

test('all new custom CSS classes use the neat- prefix', () => {
  const violations: string[] = [];
  for (const file of cssFiles) {
    const classes = collectCssClasses(join(process.cwd(), file));
    for (const name of [...classes].sort()) {
      if (
        name.startsWith('neat-') ||
        name.startsWith('cm-') ||
        name.startsWith('vscode-') ||
        LEGACY_CSS_CLASS_ALLOWLIST.has(name)
      ) {
        continue;
      }
      violations.push(`${file}: .${name}`);
    }
  }
  assert.deepEqual(
    violations,
    [],
    `New CSS classes must start with "neat-" (or be explicitly justified in LEGACY_CSS_CLASS_ALLOWLIST): ${violations.join(', ')}`,
  );
});
