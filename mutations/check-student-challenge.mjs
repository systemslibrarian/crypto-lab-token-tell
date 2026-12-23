/** Tier A Token Tell Challenge mutations; every edit runs only in a temporary copy. */
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temporary = mkdtempSync(join(tmpdir(), 'token-tell-challenge-mutations-'));
const challenge = 'src/token-challenge.ts';
const tests = ['src/token-challenge.test.ts'];
const original = readFileSync(join(root, challenge), 'utf8');
const digest = (value) => createHash('sha256').update(value).digest('hex');
const lockedRunner = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
  .packages['node_modules/crypto-lab-hidden-bit'];

const owners = {
  'inverted win check': 'independently derives the exact paired-corpus outcomes',
  'fixed hidden class': 'uses an unbiased class and rejection-sampled corpus index',
  'biased corpus index': 'uses an unbiased class and rejection-sampled corpus index',
  'invalid fixture class accepted': 'rejects invalid answers, fixtures and random sources',
  'invalid fixture index accepted': 'rejects invalid answers, fixtures and random sources',
  'reversed class corpus': 'independently derives the exact paired-corpus outcomes',
  'unpinned score accepted': 'refuses a scorer result that is not in the pinned class distribution',
  'returned score shifted': 'independently derives the exact paired-corpus outcomes',
  'returned threshold shifted': 'independently derives the exact paired-corpus outcomes',
  'sample argument accepted': 'enforces one no-argument call, sticky failures and closed state',
  'second sample accepted': 'enforces one no-argument call, sticky failures and closed state',
  'sticky failure forgotten': 'enforces one no-argument call, sticky failures and closed state',
  'invalid answer accepted': 'rejects invalid answers, fixtures and random sources',
  'game remains open after scoring': 'enforces one no-argument call, sticky failures and closed state',
  'hidden class exposed in record': 'returns only the public no-edit score contract and independent records',
  'corpus index exposed in record': 'returns only the public no-edit score contract and independent records',
  'scored positions disclosed by sample': 'returns only the public no-edit score contract and independent records',
  'null argument refused': 'accepts exactly the no-argument forms the Python runner sends',
  'outcome hides the true class': 'explains each outcome with the answer and the true class',
};

const mutations = [
  ['inverted win check', [['const won = guess === chosen.bit;', 'const won = guess !== chosen.bit;']]],
  ['fixed hidden class', [['return (freshByte(platform) & 1) as Bit;', 'freshByte(platform); return 0;']]],
  ['biased corpus index', [['while (value >= 240) value = freshByte(platform);', 'while (false && value >= 240) value = freshByte(platform);']]],
  ['invalid fixture class accepted', [["if (fixture.bit !== 0 && fixture.bit !== 1) {", "if (false && fixture.bit !== 0 && fixture.bit !== 1) {"]]],
  ['invalid fixture index accepted', [['if (!Number.isInteger(fixture.index) || fixture.index < 0 || fixture.index >= SAMPLE_COUNT_PER_CLASS) {', 'if (false && (!Number.isInteger(fixture.index) || fixture.index < 0 || fixture.index >= SAMPLE_COUNT_PER_CLASS)) {']]],
  ['reversed class corpus', [['const ids = (bit === 0 ? corpus.corpus_token_ids : corpus.watermarked_corpus_token_ids)[index];', 'const ids = (bit === 1 ? corpus.corpus_token_ids : corpus.watermarked_corpus_token_ids)[index];']]],
  ['unpinned score accepted', [['if (measured.score === null || !pinned.some((value) => Math.abs(measured.score! - value) <= SCORE_TOLERANCE)) {', 'if (measured.score === null || (SCORE_TOLERANCE < 0 && !pinned.some((value) => Math.abs(measured.score! - value) <= SCORE_TOLERANCE))) {']]],
  ['returned score shifted', [['return { score: measured.score, scoredPositions: measured.scoredPositions };', 'return { score: measured.score + 1, scoredPositions: measured.scoredPositions };']]],
  ['returned threshold shifted', [['          threshold: DETECTOR_THRESHOLD,', '          threshold: DETECTOR_THRESHOLD + 1,']]],
  ['sample argument accepted', [["if (!noArgument(raw)) return fail(new TypeError('sample takes no argument.'));", "if (false && !noArgument(raw)) return fail(new TypeError('sample takes no argument.')); "]]],
  ['second sample accepted', [["if (calls >= 1) return fail(new RangeError('sample may be called once.'));", "if (calls >= 2) return fail(new RangeError('sample may be called once.')); "]]],
  ['sticky failure forgotten', [['if (failure) throw failure;', 'if (false) throw failure;']]],
  ['invalid answer accepted', [
    ["if (raw !== 0 && raw !== 1) return fail(new TypeError('Return exactly integer 0 or 1.'));", "if (raw !== 0 && raw !== 1 && raw !== 2) return fail(new TypeError('Return exactly integer 0 or 1.'));"],
    ['    return raw;\n', '    return raw as Bit;\n'],
  ]],
  ['game remains open after scoring', [['      closed = true;', '      closed = false;']]],
  ['hidden class exposed in record', [['          calls,\n', '          calls, bit: chosen.bit,\n']]],
  ['corpus index exposed in record', [['          calls,\n', '          calls, index: chosen.index,\n']]],
  ['scored positions disclosed by sample', [['          token_count: TOKEN_COUNT,\n', '          scored_positions: sample.scoredPositions,\n          token_count: TOKEN_COUNT,\n']]],
  ['null argument refused', [['return raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0);', 'return raw === undefined || (Array.isArray(raw) && raw.length === 0);']]],
  ['outcome hides the true class', [['This game used class ${chosen.bit} (${CLASS_NAMES[chosen.bit]}).', 'This game is over (${CLASS_NAMES.length} classes).']]],
];

const evidence = {
  recordedAt: new Date().toISOString(), baselinePassed: 0, baselineBuildPassed: false,
  baselineBundle: null, sourceSha256: digest(original),
  testsSha256: digest(readFileSync(join(root, tests[0]), 'utf8')),
  runnerSha256: digest(readFileSync(fileURLToPath(import.meta.url), 'utf8')),
  sharedRunner: { resolved: lockedRunner?.resolved, integrity: lockedRunner?.integrity },
  mutations: [], restoredPassed: 0, restored: false, allKilled: false,
};

function requireBuild(label) {
  const result = spawnSync('npm', ['run', 'build'], {
    cwd: temporary, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`${label} did not typecheck and build: ${result.error ?? result.stdout + result.stderr}`);
  }
}

function productionBundle() {
  const assets = join(temporary, 'dist', 'assets');
  const candidates = readdirSync(assets)
    .filter((name) => /^index-[A-Za-z0-9_-]+\.js$/.test(name))
    .map((name) => join(assets, name)).filter((file) => statSync(file).isFile());
  if (candidates.length !== 1) throw new Error(`Expected one index bundle; found ${candidates.length}.`);
  return { file: candidates[0].slice(temporary.length + 1), sha256: digest(readFileSync(candidates[0])) };
}

function runTests() {
  const reportPath = join(temporary, 'mutation-test-report.json');
  rmSync(reportPath, { force: true });
  const result = spawnSync(process.execPath, [
    join(root, 'node_modules/vitest/vitest.mjs'), 'run', ...tests,
    '--reporter=json', `--outputFile=${reportPath}`, '--maxWorkers=2',
  ], { cwd: temporary, encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const failedAssertions = report.testResults.flatMap((file) =>
    file.assertionResults.filter((entry) => entry.status === 'failed')
      .map((entry) => ({ name: entry.fullName, messages: entry.failureMessages })));
  return { code: result.status, report, failedAssertions };
}

const restore = () => writeFileSync(join(temporary, challenge), original);
const skip = new Set(['node_modules', '.git', 'dist', 'test-results', 'playwright-report']);

try {
  cpSync(root, temporary, {
    recursive: true,
    filter: (source) => !skip.has(source.slice(root.length + 1).split(/[\\/]/)[0]),
  });
  symlinkSync(join(root, 'node_modules'), join(temporary, 'node_modules'), 'dir');
  requireBuild('Baseline');
  evidence.baselineBuildPassed = true;
  const baselineBundle = productionBundle();
  evidence.baselineBundle = baselineBundle;
  const baseline = runTests();
  if (baseline.code !== 0 || baseline.report.numPassedTests < 1) throw new Error('Baseline tests must pass first.');
  evidence.baselinePassed = baseline.report.numPassedTests;
  console.log(`Baseline: ${baseline.report.numPassedTests} tests passed.`);

  for (const [name, edits] of mutations) {
    restore();
    for (const [before, after] of edits) {
      const current = readFileSync(join(temporary, challenge), 'utf8');
      if (current.split(before).length !== 2) throw new Error(`Mutation anchor must occur exactly once: ${name}`);
      writeFileSync(join(temporary, challenge), current.replace(before, after));
    }
    requireBuild(`Mutation ${name}`);
    const mutatedBundle = productionBundle();
    if (mutatedBundle.sha256 === baselineBundle.sha256) throw new Error(`Mutation ${name} did not move the bundle.`);
    const result = runTests();
    if (result.code === 0) throw new Error(`SURVIVED: ${name}`);
    const owner = result.failedAssertions.find((entry) => entry.name.endsWith(owners[name]));
    if (!owner) throw new Error(`Mutation ${name} did not fail ${owners[name]}; failures: ${result.failedAssertions.map((entry) => entry.name).join(' | ')}`);
    evidence.mutations.push({
      name, owner: owner.name, failureMessages: owner.messages.map((message) => message.slice(0, 600)),
      buildPassed: true, baselineBundleSha256: baselineBundle.sha256,
      mutatedBundleSha256: mutatedBundle.sha256,
      mutatedSourceSha256: digest(readFileSync(join(temporary, challenge), 'utf8')), killed: true,
    });
    console.log(`KILLED: ${name} (${owner.name}).`);
  }

  restore();
  requireBuild('Restoration');
  const restoredBundle = productionBundle();
  const restored = runTests();
  evidence.restoredPassed = restored.report.numPassedTests;
  evidence.restoredBundle = restoredBundle;
  evidence.restoredBundleMatchesBaseline = restoredBundle.sha256 === baselineBundle.sha256;
  evidence.restored = restored.code === 0
    && evidence.restoredPassed === evidence.baselinePassed
    && evidence.restoredBundleMatchesBaseline
    && digest(readFileSync(join(temporary, challenge), 'utf8')) === digest(original)
    && digest(readFileSync(join(root, challenge), 'utf8')) === digest(original);
  if (!evidence.restored) throw new Error('Restored source, bundle or tests did not return to baseline.');
  evidence.allKilled = evidence.mutations.length === mutations.length;
  console.log(`All ${mutations.length} Token Tell Challenge conditions were killed; restored source passes ${evidence.restoredPassed} tests.`);
} finally {
  mkdirSync(join(root, 'docs/evidence'), { recursive: true });
  writeFileSync(join(root, 'docs/evidence/student-challenge-mutations.json'), `${JSON.stringify(evidence, null, 2)}\n`);
  rmSync(temporary, { recursive: true, force: true });
}
