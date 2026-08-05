import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuote, quoteMatches } from '../scripts/lib/quotes.mjs';

const COMMENT =
  'Scope this query by `tenantId` in the first match stage, otherwise a network admin sees every account.';

test('a verbatim quote matches', () => {
  assert.equal(quoteMatches(COMMENT, COMMENT), true);
  assert.equal(quoteMatches('in the first match stage', COMMENT), true);
});

test('formatting and smart quotes do not break a match', () => {
  assert.equal(quoteMatches('scope this query by tenantId in the FIRST match stage', COMMENT), true);
  assert.equal(quoteMatches('“otherwise a network admin sees every account”', COMMENT), true);
  assert.equal(quoteMatches('otherwise a network   admin\nsees every account', COMMENT), true);
});

test('an ellipsis may elide the middle, in order', () => {
  assert.equal(quoteMatches('Scope this query by `tenantId`… sees every account', COMMENT), true);
  assert.equal(quoteMatches('Scope this query by `tenantId`...otherwise a network admin', COMMENT), true);
  assert.equal(quoteMatches('sees every account… Scope this query by `tenantId`', COMMENT), false);
});

test('a trailing ellipsis marks a truncated quote', () => {
  assert.equal(quoteMatches('Scope this query by `tenantId` in the first match…', COMMENT), true);
});

test('smoothed wording is rejected', () => {
  assert.equal(
    quoteMatches('Scope this query by `tenantId` and reject any request from a network admin account.', COMMENT),
    false,
  );
  assert.equal(quoteMatches('Always scope your queries by tenant.', COMMENT), false);
});

test('quotes too short to identify anything are rejected', () => {
  assert.equal(quoteMatches('scope', COMMENT), false);
  assert.equal(quoteMatches('', COMMENT), false);
});

test('a long quote survives a stitched tail but not a fabricated one', () => {
  const stitched = 'Scope this query by `tenantId` in the first match stage, and add a test for the admin case.';
  assert.equal(quoteMatches(stitched, COMMENT), true);
  assert.equal(quoteMatches('We decided in standup to scope queries by tenant everywhere in this file.', COMMENT), false);
});

test('normalizeQuote strips markdown noise before comparing', () => {
  assert.equal(normalizeQuote('> quoted\n**Use** `cn`'), 'use cn');
});

test('markdown formatting is not part of the wording', () => {
  assert.equal(quoteMatches('Use the `cn` helper here', 'Use the **cn** helper here'), true);
});
