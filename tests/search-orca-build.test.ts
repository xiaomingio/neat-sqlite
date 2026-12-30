import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CellSearch } from '../src/CellSearch';
import { SqlTextSearch } from '../src/webview/SqlTextSearch';
import { EditorState } from '@codemirror/state';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { compileFilters, validateCustomExpression } from '../src/ColumnFilter';
import { CsvImport } from '../src/CsvImport';
import { RegexReplacement } from '../src/RegexReplacement';
import { RE2JS } from 're2js';

test('CellSearch matches literal and whole words with case and replacement safety', () => {
  const value = { type: 'text', value: 'Cat concatenate CAT cat2 cat' } as const;
  assert.equal(new CellSearch('cat', true).match(value)?.start, 7);
  assert.equal(new CellSearch('cat', false, undefined, false, true).match(value)?.end, 3);
  assert.equal(new CellSearch('cat', false, undefined, false, true).match({ type: 'text', value: 'cat2' }), undefined);
  assert.equal(new CellSearch('(cat)', false, '$1!', true, true).match({ type: 'text', value: 'CAT cat' })?.after, 'CAT! cat!');
  assert.equal(new CellSearch('$', true, '$1', false).match({ type: 'text', value: 'a$b' })?.after, 'a$1b');
  assert.equal(new CellSearch('cat', true).match({ type: 'integer', value: '123' }), undefined);
});

function fakeView(text: string) {
  let state = EditorState.create({ doc: text });
  const view: any = { state, scrollDOM: { scrollTop: 0 }, dispatch(tr: any) { state = state.update(tr).state; view.state = state; }, coordsAtPos() { return undefined; } };
  return view;
}

test('SqlTextSearch supports whole word, regex, case and literal $1 replacement', async () => {
  const view = fakeView('cat concatenate CAT cat2 cat');
  const search = new SqlTextSearch(view);
  const options = { scope: 'table' as const, search: 'cat', replacement: '$1', matchCase: false, regex: false, wholeWord: true };
  const preview = await search.search(options);
  assert.equal(preview.count, 3); assert.equal(preview.changes, 3);
  assert.equal(await search.apply(options, preview.token), 3);
  assert.equal(view.state.doc.toString(), '$1 concatenate $1 cat2 $1');
  const regex = { ...options, search: '(\\$1)', replacement: '[$1]', regex: true, wholeWord: false };
  const rp = await search.search(regex); assert.equal(rp.count, 3); assert.equal(await search.replaceOne(regex, rp.token, rp.samples[0]!), 4);
  assert.match(view.state.doc.toString(), /^\[\$1\]/);
});

test('Orca WASM memory engine supports browsing, staged history, SQL, search, CSV and byte round trips', process.env.NODE_V8_COVERAGE ? { skip: 'bundled Orca integration runs in npm test; generated bundle is excluded from source coverage' } : {}, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'neat-orca-test-'));
  const outfile = join(dir, 'browser.cjs');
  await build({ entryPoints: [join(process.cwd(), 'src/orca/BrowserSqliteDatabase.ts')], bundle: true, platform: 'node', format: 'cjs', loader: { '.wasm': 'binary' }, outfile });
  const mod: any = await import(outfile + `?v=${Date.now()}`);
  const db = await mod.BrowserSqliteDatabase.open(new ArrayBuffer(0), false);
  try {
    db.sqlWrite('CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT, score INTEGER)');
    db.sqlWrite("INSERT INTO items(name,score) VALUES ('alpha',3),('beta',1),('alphabet',2),('gamma',4)");
    assert.equal(db.metadata()[0].name, 'items');
    const page = db.page({ table: 'items', offset: 0, limit: 2, sort: [{ column: 'score', direction: 'DESC' }] });
    assert.deepEqual(page.rows.map((r: any) => r.values[1].value), ['gamma', 'alpha']);
    assert.deepEqual(db.page({ table: 'items', offset: 0, limit: 10, filters: [{ column: 'name', mode: 'text', text: 'alpha' }] }).rows.map((r: any) => r.values[1].value), ['alpha', 'alphabet']);
    db.edit([{ kind: 'update', table: 'items', key: page.rows[0].key, column: 'name', value: { type: 'text', value: 'delta' } }]);
    assert.equal(db.status().pending, 1); db.undo(); assert.equal(db.status().pending, 0); db.redo(); assert.equal(db.status().pending, 1); assert.equal(db.save(), true);
    const bytes = db.exportBytes(); assert.ok(bytes.byteLength > 100);
    const reopened = await mod.BrowserSqliteDatabase.open(bytes, true); try { assert.equal(reopened.page({ table: 'items', offset: 0, limit: 10 }).rows[0].values[1].value, 'alpha'); } finally { reopened.close(); }
    assert.equal(db.sqlQuery('SELECT count(*) FROM items').rows[0][0].value, '4'); assert.throws(() => db.sqlQuery('DELETE FROM items'));
    db.sqlWrite("INSERT INTO items(name,score) VALUES ('delta',5)");
    const req = { table: 'items', scope: { type: 'table' }, search: 'delta', replacement: 'DELTA', matchCase: true };
    const preview = await db.search(req, 'replacePreview'); assert.equal(preview.count, 2); assert.equal((await db.search({ ...req, preview: preview.token }, 'replaceApply')).changes, 2);
    assert.match(db.exportCsv({ table: 'items', offset: 0, limit: 10 }), /id,name,score/);
  } finally { db.close(); }
});

test('build outputs stay synchronized with root metadata and include entry files', async () => {
  const root = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8'));
  const vscode = JSON.parse(await readFile(join(process.cwd(), 'build/vscode/package.json'), 'utf8'));
  const orca = JSON.parse(await readFile(join(process.cwd(), 'build/orca/orca-plugin.json'), 'utf8'));
  for (const output of [vscode, orca]) { for (const key of ['version', 'description', 'license']) assert.equal(output[key], root[key], key); }
  assert.equal(vscode.name, root.name); assert.equal(orca.id, root.name);
  assert.ok((await readFile(join(process.cwd(), 'build/vscode/dist/extension.js'))).byteLength > 0);
  assert.ok((await readFile(join(process.cwd(), 'build/orca/dist/index.html'))).byteLength > 0);
});

test('SqlTextSearch rejects stale operations and handles selection lifecycle', async () => {
  const view = fakeView('one two\none two');
  const search = new SqlTextSearch(view);
  assert.equal(search.selectionSize, 0);
  await assert.rejects(search.search({ scope: 'selection', search: 'one', matchCase: true, regex: false }), /Select SQL/);
  await assert.rejects(search.search({ scope: 'table', search: '', matchCase: true, regex: false }), /Enter search/);
  const opts = { scope: 'table' as const, search: 'one', replacement: 'ONE', matchCase: true, regex: false };
  const preview = await search.search(opts);
  await assert.rejects(search.apply(opts, 'bad'), /changed/);
  await assert.rejects(search.replaceOne(opts, preview.token, { ...preview.samples[0]!, key: 'bad' }), /unavailable/);
  await assert.rejects(search.locate('bad', preview.samples[0]!), /changed/);
  const locate = await search.locate(preview.token, preview.samples[0]!); assert.equal(await locate(), undefined);
  await search.restore(); search.capture();
  const update: any = view.state.update({ changes: { from: 0, insert: 'x' }, userEvent: 'input.test' }); view.dispatch(update);
  assert.equal(search.observe({ docChanged: true, selectionSet: false, changes: update.changes, state: view.state, transactions: [update] } as any), 'doc');
  const changedAgain: any = view.state.update({ changes: { from: 0, insert: 'y' }, userEvent: 'input.test' }); view.dispatch(changedAgain);
  await assert.rejects(search.restore(), /changed/);
  const selectUpdate: any = view.state.update({ selection: { anchor: 1 }, userEvent: 'select' }); view.dispatch(selectUpdate);
  assert.equal(search.observe({ docChanged: false, selectionSet: true, changes: selectUpdate.changes, state: view.state, transactions: [selectUpdate] } as any), 'selection');
});

test('CellSearch validates limits, nonmatches and snapshot expiry paths', () => {
  assert.throws(() => new CellSearch('', true));
  assert.throws(() => new CellSearch('x', true, 'x'.repeat(65537)));
  assert.throws(() => new CellSearch('x'.repeat(4097), true, undefined, true));
  const search = new CellSearch('needle', true);
  assert.equal(search.match({ type: 'text', value: 'other' }), undefined);
  assert.equal(search.match({ type: 'blob', value: '00' } as any), undefined);
  const query: any = { table: 't', offset: 0, limit: 1 }; const page: any = { rows: [{ key: '1', values: [] }] };
  search.rememberPage(query, page, 'main'); assert.ok(page.snapshot); assert.deepEqual(search.page(page.snapshot!).query, query);
  const results = search.rememberResults(query, [], 0, 0, [], 'fp', 'sig', 'main');
  assert.throws(() => search.validatePreview(undefined, 'fp', 'sig'));
  assert.throws(() => search.target(results.token, 'missing', 'x', 'sig'));
  assert.throws(() => search.result(results.token, 'missing', 'x'));
  assert.throws(() => search.page('expired'));
});

test('filter and CSV compilers reject unsafe and malformed boundaries', () => {
  assert.throws(() => validateCustomExpression(''), /WHERE/); assert.throws(() => validateCustomExpression('('), /parentheses/); assert.throws(() => validateCustomExpression("'unterminated"), /quote/); assert.throws(() => validateCustomExpression('select 1'), /SQL statements/); assert.throws(() => validateCustomExpression('x IN y'), /parenthesized/);
  assert.throws(() => compileFilters([{ column: 'x', mode: 'number', operator: 'eq', value: 'NaN' } as any], ['x']), /finite/);
  assert.throws(() => compileFilters([{ column: 'x', mode: 'values', values: [{ type: 'blob', value: 'f' }] } as any], ['x']), /binary/);
  assert.throws(() => compileFilters([{ column: 'x', mode: 'text', text: 'x'.repeat(65537) } as any], ['x']), /Text filters/);
  assert.throws(() => compileFilters([{ column: 'x', mode: 'wat' } as any], ['x']), /valid filter mode/);
  assert.throws(() => new CsvImport(''), /header/);
  const csv = new CsvImport('a,b\n1,\n2,\\N');
  assert.throws(() => csv.values([]), /Map/);
  assert.throws(() => csv.values([{ source: 0, column: 'a', type: 'text', empty: 'text' }, { source: 0, column: 'a', type: 'text', empty: 'text' }] as any), /unique/);
  assert.deepEqual(JSON.parse(JSON.stringify(csv.values([{ source: 0, column: 'a', type: 'auto', empty: 'default' }, { source: 1, column: 'b', type: 'text', empty: 'null' }], '\\N')[0])), { a: { type: 'integer', value: '1' }, b: { type: 'null', value: '' } });
});
