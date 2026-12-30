import test from 'node:test';
import assert from 'node:assert/strict';

interface CoverageFileEntry {
  file: string;
  lines: number;
  branches: number;
  funcs: number;
}

interface CoverageSummary {
  lines: number;
  branches: number;
  funcs: number;
  files: CoverageFileEntry[];
}

interface CoverageThresholds {
  lines?: number;
  branches?: number;
  funcs?: number;
}

interface CoverageGateResult {
  ok: boolean;
  failures: string[];
  summary: CoverageSummary;
  thresholds: CoverageThresholds;
}

// @ts-expect-error Untyped local CLI script (.mjs)
import * as coverageGateModule from '../scripts/coverage-gate.mjs';

const {
  DEFAULT_THRESHOLDS,
  evaluateCoverageGate,
  parseCoverageSummary,
} = coverageGateModule as {
  DEFAULT_THRESHOLDS: { lines: number; branches: number };
  parseCoverageSummary: (output: string) => CoverageSummary;
  evaluateCoverageGate: (
    summary: { lines?: number; branches?: number; funcs?: number },
    thresholds?: CoverageThresholds,
  ) => CoverageGateResult;
};

const SAMPLE_REPORT = [
  'ℹ tests 75',
  'ℹ pass 74',
  'ℹ fail 0',
  'ℹ start of coverage report',
  'ℹ ------------------------------------------------------------------------------',
  'ℹ file                     | line % | branch % | funcs % | uncovered lines',
  'ℹ ------------------------------------------------------------------------------',
  'ℹ src                      |        |          |         | ',
  'ℹ  CellSearch.ts           |  98.68 |    92.21 |  100.00 | 29',
  'ℹ  SqliteDatabase.ts       |  95.52 |    80.79 |   95.98 | 52 66',
  'ℹ  webview                 |        |          |         | ',
  'ℹ   Locale.ts              | 100.00 |    95.00 |  100.00 | ',
  'ℹ ------------------------------------------------------------------------------',
  'ℹ all files                |  97.37 |    85.03 |   96.88 | ',
  'ℹ ------------------------------------------------------------------------------',
  'ℹ end of coverage report',
].join('\n');

test('parseCoverageSummary parses totals and filters directory/header rows', () => {
  const summary = parseCoverageSummary(SAMPLE_REPORT);
  assert.equal(summary.lines, 97.37);
  assert.equal(summary.branches, 85.03);
  assert.equal(summary.funcs, 96.88);
  assert.deepEqual(
    summary.files.map(item => item.file),
    ['CellSearch.ts', 'SqliteDatabase.ts', 'Locale.ts'],
  );
});

test('parseCoverageSummary strips ANSI color codes and ignores lines outside markers', () => {
  const noisy = [
    '\u001b[32mℹ all files                |  10.00 |    10.00 |   10.00 |\u001b[0m',
    'ℹ start of coverage report',
    '\u001b[34mℹ all files                |  92.50 |    81.25 |   95.00 |\u001b[0m',
    'ℹ end of coverage report',
    'ℹ all files                |  20.00 |    20.00 |   20.00 |',
  ].join('\n');

  const summary = parseCoverageSummary(noisy);
  assert.equal(summary.lines, 92.5);
  assert.equal(summary.branches, 81.25);
  assert.equal(summary.funcs, 95);
  assert.deepEqual(summary.files, []);
});

test('parseCoverageSummary throws when all files summary is missing', () => {
  assert.throws(
    () => parseCoverageSummary('ℹ tests 1\nℹ pass 1\n'),
    /Could not find "all files" coverage summary/,
  );
});

test('evaluateCoverageGate passes at or above default thresholds', () => {
  assert.deepEqual(DEFAULT_THRESHOLDS, { lines: 90, branches: 80 });
  const exact = evaluateCoverageGate({ lines: 90, branches: 80, funcs: 90 });
  assert.equal(exact.ok, true);
  assert.deepEqual(exact.failures, []);

  const above = evaluateCoverageGate({ lines: 97.37, branches: 85.03, funcs: 96.88 });
  assert.equal(above.ok, true);
  assert.deepEqual(above.failures, []);
});

test('evaluateCoverageGate reports failures for lines, branches, and optional funcs', () => {
  const failLines = evaluateCoverageGate({ lines: 89.99, branches: 85, funcs: 90 });
  assert.equal(failLines.ok, false);
  assert.equal(failLines.failures.length, 1);
  assert.match(failLines.failures[0], /Line coverage 89\.99% is below threshold 90\.00%/);

  const failBoth = evaluateCoverageGate({ lines: 80, branches: 79.5, funcs: 70 }, { lines: 90, branches: 80, funcs: 85 });
  assert.equal(failBoth.ok, false);
  assert.equal(failBoth.failures.length, 3);
  assert.match(failBoth.failures[0], /Line coverage/);
  assert.match(failBoth.failures[1], /Branch coverage/);
  assert.match(failBoth.failures[2], /Function coverage/);
});

test('evaluateCoverageGate rejects missing numeric coverage fields', () => {
  const result = evaluateCoverageGate({ lines: Number.NaN, branches: undefined });
  assert.equal(result.ok, false);
  assert.equal(result.failures.length, 2);
});
