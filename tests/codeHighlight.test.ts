/*
Purpose: Verify cell language detection heuristics and StreamLanguage parsers for all 6 syntax modes.
*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  detectCellLanguage,
  jsonLanguage,
  markdownLanguage,
  xmlLanguage,
  yamlLanguage,
} from '../src/webview/CodeHighlight';

test('detectCellLanguage detects valid JSON objects and arrays', () => {
  assert.equal(detectCellLanguage('payload', 'TEXT', '{"a": 1, "b": [true, null, "ok"]}'), 'json');
  assert.equal(detectCellLanguage('items', 'TEXT', '  [1, 2, {"nested": true}]  '), 'json');
  assert.equal(detectCellLanguage('meta', 'JSON', '{}'), 'json');
  assert.equal(detectCellLanguage('meta', 'TEXT', '[]'), 'json');
});

test('detectCellLanguage falls back to plain for invalid or oversized JSON', () => {
  assert.equal(detectCellLanguage('payload', 'TEXT', '{not valid json}'), 'plain');
  assert.equal(detectCellLanguage('payload', 'TEXT', '[1, 2,'), 'plain');
  const hugeJson = `{"pad":"${'a'.repeat(256 * 1024 + 16)}"}`;
  assert.equal(detectCellLanguage('payload', 'TEXT', hugeJson), 'plain');
  assert.equal(detectCellLanguage('sql', 'TEXT', hugeJson), 'sql');
});

test('detectCellLanguage detects SQL by column name or statement prefix', () => {
  assert.equal(detectCellLanguage('sql', 'TEXT', 'anything inside sql column'), 'sql');
  assert.equal(detectCellLanguage('SQL', 'TEXT', 'users table'), 'sql');

  const statements = [
    'CREATE TABLE users (id INTEGER PRIMARY KEY)',
    'CREATE UNIQUE INDEX idx_email ON users(email)',
    'CREATE INDEX idx_name ON users(name)',
    'CREATE VIEW v_users AS SELECT id FROM users',
    'CREATE TRIGGER tr_users AFTER INSERT ON users BEGIN SELECT 1; END',
    'CREATE VIRTUAL TABLE docs USING fts5(content)',
    'create temp table scratch (id int)',
    'SELECT * FROM users',
    'insert into users(name) values ("alice")',
    'UPDATE users SET active = 1',
    'DELETE FROM users WHERE id = 1',
    'WITH cte AS (SELECT 1) SELECT * FROM cte',
    'PRAGMA table_info(users)',
    'ALTER TABLE users ADD COLUMN age INTEGER',
    'DROP TABLE old_users',
  ];
  for (const statement of statements) {
    assert.equal(detectCellLanguage('body', 'TEXT', statement), 'sql', `Expected sql for: ${statement}`);
  }
});

test('detectCellLanguage handles leading SQL comments before statements', () => {
  assert.equal(detectCellLanguage('query', 'TEXT', '-- leading comment\nSELECT 1'), 'sql');
  assert.equal(detectCellLanguage('query', 'TEXT', '/* block comment */ CREATE TABLE t (id INT)'), 'sql');
  assert.equal(detectCellLanguage('query', 'TEXT', '-- first\n/* second */\nWITH x AS (SELECT 1) SELECT * FROM x'), 'sql');
  assert.equal(detectCellLanguage('query', 'TEXT', '-- unterminated comment'), 'plain');
  assert.equal(detectCellLanguage('query', 'TEXT', '/* unterminated block'), 'plain');
});

test('detectCellLanguage detects HTML and XML', () => {
  assert.equal(detectCellLanguage('body', 'TEXT', '<?xml version="1.0"?><root/>'), 'xml');
  assert.equal(detectCellLanguage('body', 'TEXT', '<!DOCTYPE html><html><body>Hi</body></html>'), 'xml');
  assert.equal(detectCellLanguage('markup', 'TEXT', '<div class="card"><p>Hello</p></div>'), 'xml');
  assert.equal(detectCellLanguage('icon', 'TEXT', '<svg viewBox="0 0 16 16" />'), 'xml');
  assert.equal(detectCellLanguage('notes', 'TEXT', '<not closed tag'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', 'a < b and c > d'), 'plain');
});

test('detectCellLanguage detects Markdown without false positives on ordinary prose', () => {
  assert.equal(detectCellLanguage('body', 'TEXT', '# Title\n\nParagraph text'), 'markdown');
  assert.equal(detectCellLanguage('body', 'TEXT', '```ts\nconst x = 1;\n```'), 'markdown');
  assert.equal(detectCellLanguage('body', 'TEXT', 'See [docs](https://example.com) for info'), 'markdown');
  assert.equal(detectCellLanguage('todo', 'TEXT', '- [x] Done\n- [ ] Pending'), 'markdown');
  assert.equal(detectCellLanguage('notes', 'TEXT', '> Quote\n- item one'), 'markdown');
  assert.equal(detectCellLanguage('notes', 'TEXT', '- item one\n**important** note'), 'markdown');
  assert.equal(detectCellLanguage('markdown', 'TEXT', '## Single heading'), 'markdown');
  assert.equal(detectCellLanguage('md', 'TEXT', '`inline code`'), 'markdown');

  // Negative cases: ordinary prose must stay plain
  assert.equal(detectCellLanguage('notes', 'TEXT', 'VIP, prefers "email"'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', 'Hello #1'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', '#1 favorite customer'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', '# Single line not multiline'), 'plain');
});

test('detectCellLanguage detects YAML without false positives on single colons or URLs', () => {
  assert.equal(detectCellLanguage('config', 'TEXT', 'host: localhost\nport: 5432\ndebug: true'), 'yaml');
  assert.equal(detectCellLanguage('frontmatter', 'TEXT', '---\ntitle: Hello'), 'yaml');
  assert.equal(detectCellLanguage('config', 'TEXT', '# comment\nname: neat\nversion: 1'), 'yaml');

  // Negative cases
  assert.equal(detectCellLanguage('notes', 'TEXT', 'Note: please check tomorrow\nThanks'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', 'https://example.com\nhttp://test.com'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', 'single: value'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', '<tag>\na: 1\nb: 2\n</tag>'), 'xml');
});

test('detectCellLanguage returns plain for empty strings and regular text', () => {
  assert.equal(detectCellLanguage('name', 'TEXT', ''), 'plain');
  assert.equal(detectCellLanguage('name', 'TEXT', '   \n\t  '), 'plain');
  assert.equal(detectCellLanguage('name', 'TEXT', 'Alice Smith'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', 'Select an option from the dropdown'), 'sql');
  assert.equal(detectCellLanguage('notes', 'TEXT', 'Selection complete'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', 'Updated yesterday'), 'plain');
  assert.equal(detectCellLanguage('notes', 'TEXT', '12345'), 'plain');
});

test('StreamLanguage parsers tokenize representative JSON, XML/HTML, Markdown, and YAML samples', () => {
  const jsonSample = '{\n  "name": "Alice \\"A\\"\\\\",\n  "count": -42.5e+2,\n  "active": true,\n  "empty": null,\n  "items": [1, false, "x"],\n  ?\n}';
  const jsonTree = jsonLanguage.parser.parse(jsonSample);
  assert.equal(jsonTree.length, jsonSample.length);

  const xmlSample = [
    '<?xml version="1.0"?>',
    '<!-- single line comment -->',
    '<!-- multi',
    'line comment -->',
    '<root attr="value" other=\'multi',
    'line\' bare=123 ? >',
    '  <child self="ok" />',
    '  &amp; &#123; plain text',
    '</root>',
  ].join('\n');
  const xmlTree = xmlLanguage.parser.parse(xmlSample);
  assert.equal(xmlTree.length, xmlSample.length);

  const mdSample = [
    '# Heading',
    '---',
    '> Quote line',
    '- [x] Task item',
    '- List item',
    '1. Numbered item',
    'Text with `code`, **bold**, __bold__, *italic*, _italic_, and [link](https://example.com).',
    '```js',
    'const x = 1;',
    '```',
  ].join('\n');
  const mdTree = markdownLanguage.parser.parse(mdSample);
  assert.equal(mdTree.length, mdSample.length);

  const yamlSample = [
    '---',
    '# comment line',
    'host: "localhost \\"dev\\"\\\\"',
    "label: 'single'",
    'port: 5432',
    'ratio: -1.5e2',
    'enabled: true',
    'nothing: null',
    'tilde: ~',
    'list:',
    '  - item',
    'inline_map: { a: 1, b: 2 }',
    '...',
  ].join('\n');
  const yamlTree = yamlLanguage.parser.parse(yamlSample);
  assert.equal(yamlTree.length, yamlSample.length);
});
