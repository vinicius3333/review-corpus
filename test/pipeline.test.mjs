// End-to-end over the synthetic fixture corpus: no network, no model, no real people's comments.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const REPO = 'example-org/example-app';
const CORPUS = 'example-org__example-app';

let dataDir;

function run(script, args) {
  return execFileSync('node', [`scripts/${script}`, '--repo', REPO, '--data-dir', dataDir, ...args], {
    encoding: 'utf8',
  });
}

function runExpectingFailure(script, args) {
  try {
    run(script, args);
    return { status: 0, output: '' };
  } catch (error) {
    return { status: error.status, output: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

const report = (file) => JSON.parse(readFileSync(resolve(dataDir, CORPUS, 'report', file), 'utf8'));

before(() => {
  dataDir = mkdtempSync(resolve(tmpdir(), 'review-corpus-test-'));
  mkdirSync(resolve(dataDir, CORPUS), { recursive: true });
  cpSync('fixtures/corpus/raw', resolve(dataDir, CORPUS, 'raw'), { recursive: true });
  run('analyze.mjs', []);
});

test('analyze counts the corpus and leaves the bots out of it', () => {
  const summary = report('summary.json');

  assert.equal(summary.totals.prs, 4);
  assert.equal(summary.totals.botComments, 1, 'the fixture holds one bot comment and one bot review');
  assert.ok(summary.totals.acknowledgements >= 1, 'expected "lgtm" to be counted and dropped');
  assert.ok(summary.totals.substantiveFeedback >= 8);

  // The author's own "Done, thanks." never reaches the feedback counts.
  const alice = summary.reviewers.find((reviewer) => reviewer.login === 'alice-dev');
  assert.equal(alice.inlineComments, 3, 'a comment on your own PR is not review feedback');

  const logins = summary.reviewers.map((reviewer) => reviewer.login);
  assert.deepEqual(logins.filter((login) => login.includes('bot')), []);
  assert.deepEqual(logins.sort(), ['alice-dev', 'brooke-r', 'carlos-qa']);
});

test('analyze credits comments to the reviewer, never to the author of the PR', () => {
  const summary = report('summary.json');
  const brooke = summary.reviewers.find((reviewer) => reviewer.login === 'brooke-r');

  assert.ok(brooke.inlineComments >= 3);
  assert.equal(brooke.prsAuthored, 1);
  assert.ok(brooke.changesRequestedRate > 0);
});

test('analyze ranks themes the fixture was written to contain', () => {
  const themeIds = report('summary.json').themes.map((theme) => theme.id);
  for (const expected of ['authorization-and-tenancy', 'query-cost', 'reuse-existing']) {
    assert.ok(themeIds.includes(expected), `missing theme ${expected}`);
  }
});

test('analyze surfaces the symbols reviewers named', () => {
  const symbols = report('summary.json').namedSymbols.map((entry) => entry.symbol);
  assert.ok(symbols.includes('buildTenantFilter'));
  assert.ok(symbols.includes('reportError'));
});

test('analyze writes both batch families with matching comment ids', () => {
  const batches = resolve(dataDir, CORPUS, 'report', 'batches');
  const chunks = readdirSync(resolve(batches, 'chunks'));
  const themes = readdirSync(resolve(batches, 'themes'));

  assert.ok(chunks.length >= 1);
  assert.ok(themes.length >= 3);

  const chunk = JSON.parse(readFileSync(resolve(batches, 'chunks', chunks[0]), 'utf8'));
  assert.equal(chunk.repo, REPO);
  assert.ok(chunk.comments.every((comment) => /^c\d{4}$/.test(comment.id)));
  assert.ok(chunk.comments.every((comment) => ['alice-dev', 'brooke-r', 'carlos-qa'].includes(comment.author)));

  const ids = new Set(chunk.comments.map((comment) => comment.id));
  const theme = JSON.parse(readFileSync(resolve(batches, 'themes', themes[0]), 'utf8'));
  assert.ok(theme.comments.every((comment) => ids.has(comment.id)), 'theme batch ids must exist in the chunks');
});

test('verify passes when every quote is in the corpus', () => {
  writeFileSync(
    resolve(dataDir, CORPUS, 'report', 'rules.json'),
    readFileSync('fixtures/rules.verified.json', 'utf8'),
  );
  const output = run('verify.mjs', ['--annotate']);

  assert.match(output, /Verified\s+3 \(100\.0%\)/);
  assert.match(output, /Rules fully backed\s+3/);

  const annotated = report('rules.json');
  assert.equal(annotated.verification.failures, 0);
  assert.ok(annotated.themes.every((theme) => theme.rules.every((rule) => rule.verified === true)));
});

test('verify fails on a smoothed quote, a phantom PR, and a rule with no evidence', () => {
  writeFileSync(
    resolve(dataDir, CORPUS, 'report', 'rules.json'),
    readFileSync('fixtures/rules.poisoned.json', 'utf8'),
  );
  const { status, output } = runExpectingFailure('verify.mjs', []);

  assert.equal(status, 1, 'the citation gate must exit non-zero');
  assert.match(output, /\[quote-mismatch\]/);
  assert.match(output, /\[no-such-comment\]/);
  assert.match(output, /\[no-evidence\]/);
});

test('a mistyped repo is rejected before anything is written', () => {
  try {
    execFileSync('node', ['scripts/analyze.mjs', '--repo', 'not-a-repo'], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('an invalid --repo must not be accepted');
  } catch (error) {
    assert.equal(error.status, 2);
    assert.match(`${error.stderr}`, /owner\/name/);
  }
});
