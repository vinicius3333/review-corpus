import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bump,
  codeSpans,
  hasSuggestionBlock,
  isAcknowledgement,
  oneLine,
  permalinks,
  phraseKey,
  quoteScore,
  stripNoise,
  topEntries,
} from '../scripts/lib/text.mjs';

const score = (body) => quoteScore({ prose: stripNoise(body), body });

test('stripNoise drops the parts of a comment that are not the reviewer talking', () => {
  const body = [
    '<!-- hidden -->',
    '> quoting the diff here',
    'Use `buildTenantFilter` instead.',
    '```js',
    'const wrong = true;',
    '```',
    '![screenshot](https://example.com/a.png)',
  ].join('\n');
  const prose = stripNoise(body);

  assert.match(prose, /Use `buildTenantFilter` instead\./);
  assert.doesNotMatch(prose, /hidden|quoting the diff|const wrong|screenshot/);
});

test('acknowledgements are recognised so they never become rules', () => {
  for (const body of ['done', 'Done!', 'lgtm', 'thanks 🙏', 'ok', 'Fixed.', '👍', 'makes sense']) {
    assert.equal(isAcknowledgement(stripNoise(body)), true, `expected an acknowledgement: ${body}`);
  }
  for (const body of ['Use a cursor here, we are loading everything into memory.', 'Why is this async?']) {
    assert.equal(isAcknowledgement(stripNoise(body)), false, `expected feedback: ${body}`);
  }
});

test('prescriptive comments outscore chatter', () => {
  const prescriptive = score('We should scope this query by `tenantId`, otherwise every account leaks.');
  const question = score('Have you checked what happens for network admins here?');
  const chatter = score('I looked at this again this morning and thought about it for a while, no strong view.');

  assert.ok(prescriptive >= 6, `prescriptive scored ${prescriptive}`);
  assert.ok(question >= 3, `question scored ${question}`);
  assert.ok(prescriptive > chatter && question > chatter);
  assert.equal(score('lgtm'), 0);
});

test('a suggestion block earns a point and is detected', () => {
  const body = 'Prefer the helper:\n\n```suggestion\nbuildTenantFilter(user)\n```';
  assert.equal(hasSuggestionBlock(body), true);
  assert.ok(score(body) > score('Prefer the helper.'));
});

test('codeSpans keeps identifiers and drops prose in backticks', () => {
  const spans = codeSpans('Use `buildTenantFilter` or `getUserSystemId()`, not `this whole sentence` or `42`.');
  assert.deepEqual(spans.sort(), ['buildTenantFilter', 'getUserSystemId']);
});

test('permalinks pull out the precedent reviewers link to', () => {
  const found = permalinks('see https://github.com/example-org/example-app/blob/main/server/reports.js#L12 for the shape');
  assert.deepEqual(found, ['https://github.com/example-org/example-app/blob/main/server/reports.js#L12']);
});

test('phraseKey collapses punctuation so repeated one-liners group together', () => {
  assert.equal(phraseKey('Use an object!'), phraseKey('use an object'));
  assert.equal(phraseKey('  Enum? '), 'enum');
});

test('oneLine flattens and truncates with an ellipsis', () => {
  assert.equal(oneLine('two\nlines   here'), 'two lines here');
  const long = oneLine('a'.repeat(50), 10);
  assert.equal(long.length, 10);
  assert.ok(long.endsWith('…'));
});

test('counters rank by count then by name', () => {
  const counter = new Map();
  bump(counter, 'cursor');
  bump(counter, 'cursor');
  bump(counter, 'enum');
  bump(counter, 'variant', 5);
  assert.deepEqual(topEntries(counter, 2), [
    ['variant', 5],
    ['cursor', 2],
  ]);
});
