/*
Purpose: Build the VS Code host/webview bundle (build/vscode/) and/or Orca sandboxed-ui plugin bundle (build/orca/).
*/
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const targetArg = process.argv.find(arg => arg.startsWith('--target='));
const target = targetArg ? targetArg.slice('--target='.length) : 'all';

if (!['vscode', 'orca', 'all'].includes(target)) {
  console.error(`Unknown build target: ${target}. Use --target=vscode, --target=orca, or omit for both.`);
  process.exit(1);
}

const PLUGIN_SCOPE = "[data-orca-plugin='neat-sqlite']";

function splitTopLevelSelectors(selectorText) {
  const parts = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = null;
  for (let i = 0; i < selectorText.length; i += 1) {
    const ch = selectorText[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < selectorText.length) {
        current += selectorText[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '(') {
      parenDepth += 1;
      current += ch;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
    } else if (ch === '[') {
      bracketDepth += 1;
      current += ch;
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      current += ch;
    } else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) parts.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }
  const trimmed = current.trim();
  if (trimmed) parts.push(trimmed);
  return parts;
}

function scopeSingleSelector(raw, scope) {
  const sel = raw.trim();
  if (!sel) return sel;
  if (sel.includes("[data-orca-plugin='neat-sqlite']") || sel.includes('[data-orca-plugin="neat-sqlite"]')) return sel;
  if (sel === ':root') return scope;
  if (sel.startsWith(':root[')) return `${sel} ${scope}`;
  if (sel === 'html') return 'html';
  if (sel === 'body') return scope;
  if (sel.startsWith('body ')) return `${scope} ${sel.slice('body '.length)}`;
  if (sel.startsWith('body.') || sel.startsWith('body[')) return `${scope}${sel.slice('body'.length)}`;
  if (sel.startsWith('html ')) return `${scope} ${sel.slice('html '.length)}`;
  if (sel === '#app') return scope;
  if (sel === '*') return `${scope} *, ${scope} *::before, ${scope} *::after`;
  if (sel === '.sqlite-editor' || sel.startsWith('.sqlite-editor[') || sel.startsWith('.sqlite-editor.') || sel.startsWith('.sqlite-editor:')) return `${scope}${sel}`;
  if (sel.startsWith('.sqlite-editor ')) return `${scope}${sel}`;
  if (sel.startsWith(scope)) return sel;
  return `${scope} ${sel}`;
}

function findMatchingBrace(css, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < css.length; i += 1) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\' && i + 1 < css.length) {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function scopeCss(css, scope) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    if (/\s/.test(css[i])) {
      out += css[i];
      i += 1;
      continue;
    }
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end === -1) {
        out += css.slice(i);
        break;
      }
      out += css.slice(i, end + 2);
      i = end + 2;
      continue;
    }
    const open = css.indexOf('{', i);
    const semi = css.indexOf(';', i);
    if (semi !== -1 && (open === -1 || semi < open)) {
      out += css.slice(i, semi + 1);
      i = semi + 1;
      continue;
    }
    if (open === -1) {
      out += css.slice(i);
      break;
    }
    const prelude = css.slice(i, open).trim();
    const close = findMatchingBrace(css, open);
    if (close === -1) {
      out += css.slice(i);
      break;
    }
    const body = css.slice(open + 1, close);
    if (prelude.startsWith('@media') || prelude.startsWith('@supports') || prelude.startsWith('@container')) {
      out += `${prelude} {${scopeCss(body, scope)}}`;
    } else if (prelude.startsWith('@')) {
      out += `${prelude} {${body}}`;
    } else {
      const scoped = splitTopLevelSelectors(prelude)
        .map(s => scopeSingleSelector(s, scope))
        .join(', ');
      out += `${scoped} {${body}}`;
    }
    i = close + 1;
  }
  return out;
}

const rootPkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));

function pickDefined(entries) {
  return Object.fromEntries(entries.filter(([, value]) => value !== undefined));
}

async function copyIfExists(src, dest) {
  if (!existsSync(src)) return;
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(src, dest);
}

const orcaAliasPlugin = {
  name: 'neat-sqlite-orca-aliases',
  setup(buildApi) {
    // Redirect neat-sqlite's VS Code HostClient to the Orca HostClient adapter.
    buildApi.onResolve({ filter: /^\.\/HostClient(\.ts)?$/ }, args => {
      if (args.importer.includes('/src/webview/') || args.importer.includes('\\src\\webview\\')) {
        return { path: resolve(root, 'src/orca/HostClient.ts') };
      }
      return undefined;
    });
    // Redirect node:crypto to the browser randomUUID shim.
    buildApi.onResolve({ filter: /^node:crypto$/ }, () => ({
      path: resolve(root, 'src/orca/shims/node-crypto.ts'),
    }));
  },
};

async function buildVscode() {
  const outDir = resolve(root, 'build/vscode');
  const dist = resolve(outDir, 'dist');
  await rm(outDir, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });

  const vscodeManifest = JSON.parse(await readFile(resolve(root, 'src/vscode/manifest.json'), 'utf8'));
  const mergedManifest = {
    ...pickDefined([
      ['name', rootPkg.name],
      ['version', rootPkg.version],
      ['description', rootPkg.description],
      ['license', rootPkg.license],
      ['homepage', rootPkg.homepage],
      ['repository', rootPkg.repository],
      ['bugs', rootPkg.bugs],
    ]),
    ...vscodeManifest,
  };

  await Promise.all([
    writeFile(resolve(outDir, 'package.json'), `${JSON.stringify(mergedManifest, null, 2)}\n`, 'utf8'),
    copyIfExists(resolve(root, 'src/vscode/.vscodeignore'), resolve(outDir, '.vscodeignore')),
    copyIfExists(resolve(root, 'LICENSE'), resolve(outDir, 'LICENSE')),
    copyIfExists(resolve(root, 'MARKETPLACE.md'), resolve(outDir, 'MARKETPLACE.md')),
    copyIfExists(resolve(root, 'CHANGELOG.md'), resolve(outDir, 'CHANGELOG.md')),
    copyIfExists(resolve(root, 'assets/icon.png'), resolve(outDir, 'assets/icon.png')),
    build({
      entryPoints: [resolve(root, 'src/extension.ts')],
      bundle: true,
      platform: 'node',
      target: 'node20',
      format: 'cjs',
      external: ['vscode', 'sqlite3'],
      outfile: resolve(dist, 'extension.js'),
    }),
    build({
      entryPoints: [resolve(root, 'src/webview/grid.ts')],
      bundle: true,
      platform: 'browser',
      target: 'es2022',
      outfile: resolve(dist, 'grid.js'),
    }),
    copyFile(resolve(root, 'src/webview/style.css'), resolve(dist, 'style.css')),
  ]);
}

async function buildOrca() {
  const outDir = resolve(root, 'build/orca');
  const dist = resolve(outDir, 'dist');
  await rm(outDir, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });

  const orcaManifest = JSON.parse(await readFile(resolve(root, 'src/orca/manifest.json'), 'utf8'));
  const repositoryUrl = typeof rootPkg.repository === 'string'
    ? rootPkg.repository
    : rootPkg.repository?.url;
  const mergedManifest = {
    ...orcaManifest,
    ...pickDefined([
      ['version', rootPkg.version],
      ['description', rootPkg.description],
      ['license', rootPkg.license],
      ['repository', repositoryUrl],
    ]),
  };

  await Promise.all([
    writeFile(resolve(outDir, 'orca-plugin.json'), `${JSON.stringify(mergedManifest, null, 2)}\n`, 'utf8'),
    build({
      entryPoints: [resolve(root, 'src/orca/main.ts')],
      bundle: true,
      platform: 'browser',
      target: 'es2022',
      format: 'iife',
      nodePaths: [resolve(root, 'node_modules')],
      inject: [resolve(root, 'src/orca/shims/buffer.ts')],
      plugins: [orcaAliasPlugin],
      loader: { '.wasm': 'binary' },
      outfile: resolve(dist, 'grid.js'),
      logLevel: 'info',
    }),
    (async () => {
      const baseCss = await readFile(resolve(root, 'src/webview/style.css'), 'utf8');
      const orcaCss = await readFile(resolve(root, 'src/orca/orca-theme.css'), 'utf8');
      const scopedCss = scopeCss(`${baseCss}\n\n${orcaCss}`, PLUGIN_SCOPE);
      await writeFile(resolve(dist, 'style.css'), scopedCss, 'utf8');
    })(),
    copyFile(resolve(root, 'src/orca/index.html'), resolve(dist, 'index.html')),
  ]);
}

const tasks = [];
if (target === 'vscode' || target === 'all') tasks.push(buildVscode());
if (target === 'orca' || target === 'all') tasks.push(buildOrca());
await Promise.all(tasks);
