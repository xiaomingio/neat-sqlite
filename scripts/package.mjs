/*
Purpose: Package a platform-specific VSIX containing the installed native SQLite binary.
*/
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const targets = { 'darwin-arm64': 'darwin-arm64', 'darwin-x64': 'darwin-x64', 'linux-x64': 'linux-x64', 'linux-arm64': 'linux-arm64', 'win32-x64': 'win32-x64', 'win32-arm64': 'win32-arm64' };
const target = targets[`${process.platform}-${process.arch}`];
if (!target) throw new Error('Packaging is unsupported on this platform.');
const releaseDir = resolve(root, 'release');
const stageDir = resolve(root, 'build/vscode');
const stageNodeModules = resolve(stageDir, 'node_modules');
const stagePkgPath = resolve(stageDir, 'package.json');
const buildResult = spawnSync(process.execPath, [resolve(root, 'scripts/build.mjs'), '--target=vscode'], { cwd: root, stdio: 'inherit' });
if (buildResult.status !== 0) process.exit(buildResult.status ?? 1);
await mkdir(releaseDir, { recursive: true });
const rootPkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const stagePkg = JSON.parse(await readFile(stagePkgPath, 'utf8'));
const originalStagePkg = JSON.stringify(stagePkg, null, 2) + '\n';
stagePkg.dependencies = { sqlite3: rootPkg.dependencies.sqlite3 };
stagePkg.devDependencies = rootPkg.devDependencies;
await writeFile(stagePkgPath, JSON.stringify(stagePkg, null, 2) + '\n', 'utf8');
await rm(stageNodeModules, { recursive: true, force: true });
await symlink(resolve(root, 'node_modules'), stageNodeModules, 'dir');
try {
  const result = spawnSync(process.execPath, [resolve(root, 'node_modules/@vscode/vsce/vsce'), 'package', '--target', target, '--githubBranch', 'main', '--readme-path', 'MARKETPLACE.md', '--out', `${releaseDir}/`], { cwd: stageDir, stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(stageNodeModules, { recursive: true, force: true });
  await writeFile(stagePkgPath, originalStagePkg, 'utf8');
}
