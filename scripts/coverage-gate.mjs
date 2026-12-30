/*
Purpose: Run node --experimental-test-coverage and enforce minimum line and branch coverage thresholds.
*/
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_THRESHOLDS = {
  lines: 90,
  branches: 80,
};

const ANSI_ESCAPE_RE = /\u001b\[[0-9;]*m/g;

function stripAnsi(text) {
  return text.replace(ANSI_ESCAPE_RE, '');
}

function parsePercent(value) {
  const num = Number.parseFloat(value.trim());
  return Number.isFinite(num) ? num : null;
}

export function parseCoverageSummary(output) {
  const cleaned = stripAnsi(String(output ?? ''));
  const lines = cleaned.split(/\r?\n/);

  const files = [];
  let summary = null;
  let inReport = false;
  let sawStartMarker = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.includes('start of coverage report')) {
      inReport = true;
      sawStartMarker = true;
      continue;
    }
    if (trimmed.includes('end of coverage report')) {
      inReport = false;
      continue;
    }
    if (sawStartMarker && !inReport) {
      continue;
    }

    const body = rawLine.replace(/^[ℹ#]\s*/, '');
    if (!body.includes('|')) {
      continue;
    }

    const cells = body.split('|').map(cell => cell.trim());
    if (cells.length < 4) {
      continue;
    }

    const [name, lineStr, branchStr, funcStr] = cells;
    if (!name || name === 'file' || /^-+$/.test(name)) {
      continue;
    }

    const linePct = parsePercent(lineStr);
    const branchPct = parsePercent(branchStr);
    const funcPct = parsePercent(funcStr);

    if (linePct === null || branchPct === null || funcPct === null) {
      continue;
    }

    if (name === 'all files') {
      summary = {
        lines: linePct,
        branches: branchPct,
        funcs: funcPct,
      };
    } else {
      files.push({
        file: name,
        lines: linePct,
        branches: branchPct,
        funcs: funcPct,
      });
    }
  }

  if (!summary) {
    throw new Error('Could not find "all files" coverage summary in test output.');
  }

  return {
    ...summary,
    files,
  };
}

export function evaluateCoverageGate(summary, thresholds = DEFAULT_THRESHOLDS) {
  const failures = [];
  const lineThreshold = thresholds.lines ?? DEFAULT_THRESHOLDS.lines;
  const branchThreshold = thresholds.branches ?? DEFAULT_THRESHOLDS.branches;

  if (!summary || typeof summary.lines !== 'number' || !Number.isFinite(summary.lines)) {
    failures.push('Missing numeric line coverage value.');
  } else if (summary.lines < lineThreshold) {
    failures.push(`Line coverage ${summary.lines.toFixed(2)}% is below threshold ${lineThreshold.toFixed(2)}%.`);
  }

  if (!summary || typeof summary.branches !== 'number' || !Number.isFinite(summary.branches)) {
    failures.push('Missing numeric branch coverage value.');
  } else if (summary.branches < branchThreshold) {
    failures.push(`Branch coverage ${summary.branches.toFixed(2)}% is below threshold ${branchThreshold.toFixed(2)}%.`);
  }

  if (typeof thresholds.funcs === 'number' && Number.isFinite(thresholds.funcs)) {
    if (typeof summary?.funcs !== 'number' || !Number.isFinite(summary.funcs)) {
      failures.push('Missing numeric function coverage value.');
    } else if (summary.funcs < thresholds.funcs) {
      failures.push(`Function coverage ${summary.funcs.toFixed(2)}% is below threshold ${thresholds.funcs.toFixed(2)}%.`);
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    summary,
    thresholds: {
      lines: lineThreshold,
      branches: branchThreshold,
      ...(typeof thresholds.funcs === 'number' ? { funcs: thresholds.funcs } : {}),
    },
  };
}

function runCli() {
  const root = resolve(import.meta.dirname, '..');
  const testDir = resolve(root, 'tests');
  const testFiles = readdirSync(testDir)
    .filter(name => name.endsWith('.test.ts'))
    .sort()
    .map(name => `tests/${name}`);

  if (testFiles.length === 0) {
    console.error('No test files found under tests/*.test.ts');
    process.exit(1);
  }

  const result = spawnSync(
    process.execPath,
    ['--experimental-test-coverage', '--import', 'tsx', '--test', ...testFiles],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024,
    },
  );

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }

  let summary;
  try {
    summary = parseCoverageSummary(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  const evaluation = evaluateCoverageGate(summary, DEFAULT_THRESHOLDS);
  if (!evaluation.ok) {
    for (const failure of evaluation.failures) {
      console.error(`Coverage gate failed: ${failure}`);
    }
    process.exit(1);
  }

  console.log(
    `Coverage gate passed: lines ${summary.lines.toFixed(2)}% >= ${evaluation.thresholds.lines.toFixed(2)}%, ` +
    `branches ${summary.branches.toFixed(2)}% >= ${evaluation.thresholds.branches.toFixed(2)}%.`,
  );
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runCli();
}
