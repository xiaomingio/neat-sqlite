import { test } from 'node:test';
import assert from 'node:assert/strict';
import sqlite3 from 'sqlite3';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SqliteDatabase } from '../src/SqliteDatabase';
import { SqlQuery, singleStatement } from '../src/SqlQuery';
import type { Query } from '../src/protocol';

const exec = (db: sqlite3.Database, sql: string) => new Promise<void>((resolve, reject) => db.exec(sql, e => e ? reject(e) : resolve()));
const close = (db: sqlite3.Database) => new Promise<void>((resolve, reject) => db.close(e => e ? reject(e) : resolve()));
async function fixture(run: (path: string, db: sqlite3.Database, dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'neat-integration-')); const path = join(dir, 'complex.sqlite');
  const db = await new Promise<sqlite3.Database>((resolve, reject) => { const d = new sqlite3.Database(path, e => e ? reject(e) : resolve(d)); });
  try { await exec(db, `PRAGMA foreign_keys=ON; CREATE TABLE parent(id INTEGER PRIMARY KEY, label TEXT); CREATE TABLE child(parent_id INTEGER, seq INTEGER, payload BLOB, note TEXT, generated TEXT GENERATED ALWAYS AS (note || '!') STORED, PRIMARY KEY(parent_id,seq), FOREIGN KEY(parent_id) REFERENCES parent(id)) WITHOUT ROWID; INSERT INTO parent VALUES(1,'root'); INSERT INTO child(parent_id,seq,payload,note) VALUES(1,1,X'00FF',NULL); CREATE VIEW child_view AS SELECT parent_id,seq,note FROM child;`); await run(path, db, dir); } finally { await close(db); await rm(dir, { recursive: true, force: true }); }
}
const q = (table = 'child'): Query => ({ table, offset: 0, limit: 100 });

test('real disk complex schema supports staged edits, undo redo, save and reopen', async () => {
  await fixture(async path => {
    const engine = await SqliteDatabase.open(path);
    try {
      const meta = await engine.metadata(); assert.ok(meta.find(t => t.name === 'child_view' && !t.editable));
      const row = (await engine.page(q())).rows[0]!;
      assert.equal(row.values[2]?.type, 'blob'); assert.equal(row.values[3]?.type, 'null');
      await engine.edit([{ kind: 'update', table: 'child', key: row.key, column: 'note', value: { type: 'text', value: 'changed' } }]);
      assert.equal((await engine.page(q())).rows.find(r => r.key === row.key)?.values[3]?.value, 'changed'); await engine.undo(); await engine.redo(); await engine.save();
      await engine.edit([{ kind: 'insert', table: 'child', values: { parent_id: { type: 'integer', value: '1' }, seq: { type: 'integer', value: '2' }, note: { type: 'text', value: 'second' } } }]);
      const recovery = engine.recovery(); assert.ok(recovery); await engine.discard(); await engine.restore(recovery); assert.equal(engine.status().pending, 1); await engine.save();
      await engine.close();
      const reopened = await SqliteDatabase.open(path); try { assert.equal((await reopened.page(q())).rows.length, 2); assert.equal((await reopened.page(q())).rows[0]?.values[4]?.value, 'changed!'); } finally { await reopened.close(); }
    } finally { try { await engine.close(); } catch {} }
  });
});

test('external modifications trigger value and schema conflict guards', async () => {
  await fixture(async (path, external) => {
    const engine = await SqliteDatabase.open(path); try {
      const row = (await engine.page(q())).rows[0]!; await engine.edit([{ kind: 'update', table: 'child', key: row.key, column: 'note', value: { type: 'text', value: 'local' } }]);
      await exec(external, "UPDATE child SET note='outside' WHERE parent_id=1 AND seq=1"); await assert.rejects(engine.save(), /another program|conflict/i); await engine.discard();
      const refreshed = (await engine.page(q())).rows[0]!;
      await engine.edit([{ kind: 'update', table: 'child', key: refreshed.key, column: 'note', value: { type: 'text', value: 'local2' } }]); await exec(external, 'ALTER TABLE parent ADD COLUMN extra TEXT'); await assert.rejects(engine.save(), /structure|schema/i);
    } finally { await engine.close(); }
  });
});

test('maintenance and backup operate on real file and read-only SQL rejects writes', async () => {
  await fixture(async (path, _external, dir) => {
    const engine = await SqliteDatabase.open(path); try {
      const report = await engine.maintenance('check'); assert.ok(report.integrity.length > 0); await engine.maintenance('vacuum');
      const backup = join(dir, 'copy.sqlite'); await engine.backup(backup); assert.ok((await readFile(backup)).byteLength > 100);
      const query = new SqlQuery(); assert.equal((await query.execute(path, 'SELECT count(*) AS n FROM child')).rows[0]?.[0]?.value, '1');
      for (const sql of ['UPDATE child SET seq=2', 'SELECT 1; SELECT 2', 'DELETE FROM child']) await assert.rejects(query.execute(path, sql));
      await assert.rejects(query.execute(path, 'SELECT * FROM missing_table'));
    } finally { await engine.close(); }
  });
});

test('SqlQuery parser handles comments, quoted semicolons, limits and cancellation paths', async () => {
  assert.deepEqual(singleStatement("SELECT 'a;b', [x]]y] /* c */ -- d\n"), { sql: "SELECT 'a;b', [x]]y]", words: ['SELECT', 'Y'] });
  assert.throws(() => singleStatement('')); assert.throws(() => singleStatement('SELECT 1; SELECT 2')); assert.throws(() => singleStatement('/* open'));
  assert.throws(() => singleStatement('SELECT ' + 'x'.repeat(1024 * 1024 + 1)));
  const query = new SqlQuery(); const dir = await mkdtemp(join(tmpdir(), 'query-')); const path = join(dir, 'q.sqlite'); const db = new sqlite3.Database(path); await exec(db, 'CREATE TABLE t(x TEXT); INSERT INTO t VALUES (\'a\'),(\'b\')'); await close(db);
  try { await assert.rejects(query.execute(path, 'PRAGMA user_version')); assert.equal((await query.execute(path, 'VALUES (1),(2)', 1)).truncated, true); } finally { await rm(dir, { recursive: true, force: true }); }
});
