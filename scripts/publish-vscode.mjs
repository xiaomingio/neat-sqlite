/*
Purpose: Publish the complete six-platform VSIX set using an environment-only Marketplace credential.
*/
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

assert(process.env.VSCE_PAT, 'VSCE_PAT must be supplied through the environment');
import { existsSync } from 'node:fs';
let manifest;
if (existsSync('build/vscode/package.json')) {
  manifest = JSON.parse(await readFile('build/vscode/package.json', 'utf8'));
} else {
  const rootPkg = JSON.parse(await readFile('package.json', 'utf8'));
  const vscodeManifest = JSON.parse(await readFile('src/vscode/manifest.json', 'utf8'));
  manifest = { ...rootPkg, ...vscodeManifest };
}
const { name, version, publisher } = manifest;
assert(name && typeof name === 'string', 'Missing package name');
assert(version && typeof version === 'string', 'Missing package version');
assert(publisher && typeof publisher === 'string', 'Missing package publisher');
const directory = process.argv[2] ?? 'release';
const targets = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'];
const files = await readdir(directory);
const packages = targets.map((target) => {
  const fileName = `${name}-${target}-${version}.vsix`;
  assert(files.includes(fileName), `Missing package: ${fileName}`);
  return join(directory, fileName);
});
const result = spawnSync(process.execPath, ['node_modules/@vscode/vsce/vsce', 'publish', '--packagePath', ...packages, '--skip-duplicate'], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
