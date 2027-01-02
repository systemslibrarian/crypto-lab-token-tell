/**
 * Act IX mutations: each edit breaks the mechanism behind one of the act's verdicts, in a
 * temporary copy of the repository, and must be killed by the test that owns it.
 *
 * Same discipline as mutations/check-student-challenge.mjs, which guards the Challenge:
 * every anchor occurs exactly once, every mutant must typecheck and build, the production
 * bundle must change (so the edit reached shipped code), the named owner test must be
 * among the failures, and the restored tree must return to the baseline bundle and count.
 * A run with zero passing baseline tests is refused.
 */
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
const temporary = mkdtempSync(join(tmpdir(), 'token-tell-public-mutations-'));
// The second file pins the guard's focus rule, which Act IX's render-time run exposed.
const tests = ['src/watermark/public/public-watermark.test.ts', 'src/ui/busy.test.ts'];
const SCHEME = 'src/watermark/public/scheme.ts';
const ED25519 = 'src/watermark/public/ed25519.ts';
const SPOOF = 'src/watermark/public/spoof.ts';
const EDITS = 'src/watermark/edits.ts';
const BUSY = 'src/ui/busy.ts';
const files = [SCHEME, ED25519, SPOOF, EDITS, BUSY];
const originals = Object.fromEntries(files.map((file) => [file, readFileSync(join(root, file), 'utf8')]));
const digest = (value) => createHash('sha256').update(value).digest('hex');

const VECTORS = 'reproduces the message, H1, H2, the signature and the codeword';
const PLANTING = 'plants every bit with the same tokens, the same attempts and the same draws';
const DETECTIONS = 'agrees with Python on every detection case, window start included';
const RANDOM_FORGERY = 'a random 512-bit payload planted with the public embedding never verifies';
const FAIL_CLOSED = 'a generation whose bit cannot be reached stops instead of planting a wrong bit';
const LENGTHS = 'refuses a signature that is not 512 bits, an r or a seed that is not 32 bytes';
const KEYPAIR = 'generates a keypair whose private half cannot be exported';
const SPOOF_MAX = 'picks, at every position, a word whose g-value sum is the largest available';
const SEEDS = 'deletion and replacement use the seeds Act IV has always used';
const IMBALANCE = 'measures the mass on each hash class instead of assuming it is one half';
const NO_READER = 'a run no reader started never moves focus when it ends, whatever held focus as it began';
const NO_SCROLL = 'a pressed control gets focus back without scrolling the page';

/** [name, owner test, file, [[before, after], ...]] */
const mutations = [
  ['H3 bit read from the wrong end of the digest', PLANTING, SCHEME,
    [['return { bit: digest[0] >> 7, next };', 'return { bit: digest[0] & 1, next };']]],
  ['H3 forgets the bits already planted', PLANTING, SCHEME,
    [['.update(Uint8Array.from(this.planted)).digest();', '.update(Uint8Array.from(this.planted.slice(0, 0))).digest();']]],
  ['rejection sampling accepts a wrong bit', PLANTING, SCHEME,
    [['if (got === bit) {', 'if (got === bit || a >= 3) {']]],
  ['imbalance measured along the wrong chain', IMBALANCE, SCHEME,
    [['    chain.commit(next, bit);\n    if ((j + 1) % yieldEvery === 0)', '    chain.commit(next, bit ^ 1);\n    if ((j + 1) % yieldEvery === 0)']]],
  ['codeword planted without the H2 mask', VECTORS, SCHEME,
    [['const codeword = bitsOf(xor(h2(r, message), signature));', 'const codeword = bitsOf(signature);']]],
  ['H1 signs the message without r', VECTORS, SCHEME,
    [['return sha256(concat(TAG_H1, r, encodeTokens(message)));', 'return sha256(concat(TAG_H1, r.subarray(0, 0), encodeTokens(message)));']]],
  ['sampler ignores the model probabilities', VECTORS, SCHEME,
    [['    acc += model.probs[i];\n', '    acc += 1 / model.ids.length;\n']]],
  ['detector verifies without unmasking', DETECTIONS, SCHEME,
    [['return { start, message, recovered: xor(h2(r, message), bytesOf(chain.bits)) };', 'return { start, message, recovered: bytesOf(chain.bits) };']]],
  ['detector skips window starts', DETECTIONS, SCHEME,
    [['for (let start = 0; start + WINDOW_TOKENS <= tokens.length; start++) {', 'for (let start = 0; start + WINDOW_TOKENS <= tokens.length; start += WINDOW_TOKENS) {']]],
  ['detector accepts any window', RANDOM_FORGERY, SCHEME,
    [['if (await verifier.verify(h1(r, candidate.message), candidate.recovered)) {', 'if ((await verifier.verify(h1(r, candidate.message), candidate.recovered)) || candidate.recovered.length === 64) {']]],
  ['unreachable bit planted instead of failing', FAIL_CLOSED, SCHEME,
    [['    if (!planted) {\n', '    if (!planted && MAX_ATTEMPTS < 0) {\n']]],
  ['signature length unchecked', LENGTHS, SCHEME,
    [['if (signature.length * 8 !== SIGNATURE_BITS) {', 'if (signature.length * 8 !== SIGNATURE_BITS && SIGNATURE_BITS < 0) {']]],
  ['signing key generated extractable', KEYPAIR, ED25519,
    [["const pair = await subtle().generateKey(ED25519, false, ['sign', 'verify']) as CryptoKeyPair;", "const pair = await subtle().generateKey(ED25519, true, ['sign', 'verify']) as CryptoKeyPair;"]]],
  ['spoof keeps the lowest-scoring word', SPOOF_MAX, SPOOF,
    [['if (sum > bestSum) { bestSum = sum; best = candidate; }', 'if (bestSum < 0 || sum < bestSum) { bestSum = sum; best = candidate; }']]],
  ['deletion seed moved off Act IV', SEEDS, EDITS,
    [['const random = makeRandom(1000 + Math.round(strength * 1000) * 17 + repeat);', 'const random = makeRandom(1001 + Math.round(strength * 1000) * 17 + repeat);']]],
  ['replacement never replaces', SEEDS, EDITS,
    [['    random() < strength\n', '    random() < strength * 0\n']]],
  // The load-time focus jump: restore focus after every run, whoever started it.
  ['render-time run restores focus unconditionally', NO_READER, BUSY,
    [['options.startedBy === undefined ? document.activeElement : options.startedBy', 'document.activeElement']]],
  ['restored focus scrolls the page', NO_SCROLL, BUSY,
    [['target?.focus(target === recovery ? undefined : { preventScroll: true });', 'target?.focus();']]],
];

const evidence = {
  recordedAt: new Date().toISOString(), baselinePassed: 0, baselineBuildPassed: false,
  baselineBundle: null,
  sourceSha256: Object.fromEntries(files.map((file) => [file, digest(originals[file])])),
  testsSha256: digest(readFileSync(join(root, tests[0]), 'utf8')),
  testFilesSha256: Object.fromEntries(tests.map((file) => [file, digest(readFileSync(join(root, file), 'utf8'))])),
  runnerSha256: digest(readFileSync(fileURLToPath(import.meta.url), 'utf8')),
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
    '--reporter=json', `--outputFile=${reportPath}`, '--maxWorkers=1',
  ], { cwd: temporary, encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const failedAssertions = report.testResults.flatMap((file) =>
    file.assertionResults.filter((entry) => entry.status === 'failed')
      .map((entry) => ({ name: entry.fullName, messages: entry.failureMessages })));
  return { code: result.status, report, failedAssertions };
}

const restoreAll = () => {
  for (const file of files) writeFileSync(join(temporary, file), originals[file]);
};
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

  for (const [name, owner, file, edits] of mutations) {
    restoreAll();
    for (const [before, after] of edits) {
      const current = readFileSync(join(temporary, file), 'utf8');
      if (current.split(before).length !== 2) throw new Error(`Mutation anchor must occur exactly once: ${name}`);
      writeFileSync(join(temporary, file), current.replace(before, after));
    }
    requireBuild(`Mutation ${name}`);
    const mutatedBundle = productionBundle();
    if (mutatedBundle.sha256 === baselineBundle.sha256) throw new Error(`Mutation ${name} did not move the bundle.`);
    const result = runTests();
    if (result.code === 0) throw new Error(`SURVIVED: ${name}`);
    const killer = result.failedAssertions.find((entry) => entry.name.endsWith(owner));
    if (!killer) throw new Error(`Mutation ${name} did not fail "${owner}"; failures: ${result.failedAssertions.map((entry) => entry.name).join(' | ')}`);
    evidence.mutations.push({
      name, file, owner: killer.name,
      failureMessages: killer.messages.map((message) => message.slice(0, 600)),
      buildPassed: true, baselineBundleSha256: baselineBundle.sha256,
      mutatedBundleSha256: mutatedBundle.sha256,
      mutatedSourceSha256: digest(readFileSync(join(temporary, file), 'utf8')), killed: true,
    });
    console.log(`KILLED: ${name} (${killer.name}).`);
  }

  restoreAll();
  requireBuild('Restoration');
  const restoredBundle = productionBundle();
  const restored = runTests();
  evidence.restoredPassed = restored.report.numPassedTests;
  evidence.restoredBundle = restoredBundle;
  evidence.restoredBundleMatchesBaseline = restoredBundle.sha256 === baselineBundle.sha256;
  evidence.restored = restored.code === 0
    && evidence.restoredPassed === evidence.baselinePassed
    && evidence.restoredBundleMatchesBaseline
    && files.every((file) => digest(readFileSync(join(temporary, file), 'utf8')) === digest(originals[file])
      && digest(readFileSync(join(root, file), 'utf8')) === digest(originals[file]));
  if (!evidence.restored) throw new Error('Restored source, bundle or tests did not return to baseline.');
  evidence.allKilled = evidence.mutations.length === mutations.length;
  console.log(`All ${mutations.length} Act IX conditions were killed; restored source passes ${evidence.restoredPassed} tests.`);
} finally {
  mkdirSync(join(root, 'docs/evidence'), { recursive: true });
  writeFileSync(join(root, 'docs/evidence/public-watermark-mutations.json'), `${JSON.stringify(evidence, null, 2)}\n`);
  rmSync(temporary, { recursive: true, force: true });
}
