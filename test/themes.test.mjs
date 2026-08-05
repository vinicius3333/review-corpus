import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { classify, loadThemes } from '../scripts/lib/themes.mjs';

const shipped = loadThemes('config/themes.json');

test('the shipped taxonomy compiles and every theme carries patterns', () => {
  assert.ok(shipped.length >= 15);
  for (const theme of shipped) {
    assert.ok(theme.id && theme.label, `theme missing id or label: ${JSON.stringify(theme)}`);
    assert.ok(theme.matchers.length > 0, `${theme.id} has no patterns`);
  }
  assert.equal(new Set(shipped.map((theme) => theme.id)).size, shipped.length, 'duplicate theme ids');
});

test('classify returns every theme a comment touches', () => {
  const hits = classify('This permission check is missing, and the query loads everything into memory.', shipped);
  assert.ok(hits.includes('authorization-and-tenancy'));
  assert.ok(hits.includes('query-cost'));
});

test('classify returns nothing for a comment about neither', () => {
  assert.deepEqual(classify('I like this name much better than the old one', [shipped[0]]), []);
});

function themeFile(contents) {
  const path = resolve(mkdtempSync(resolve(tmpdir(), 'themes-')), 'themes.json');
  writeFileSync(path, JSON.stringify(contents));
  return path;
}

test('a malformed taxonomy fails loudly', () => {
  assert.throws(() => loadThemes(themeFile({ themes: [] })), /No themes found/);
  assert.throws(() => loadThemes(themeFile({ themes: [{ label: 'no id' }] })), /needs an id and a patterns array/);
});

test('a bare array of themes is accepted', () => {
  const themes = loadThemes(themeFile([{ id: 'x', patterns: ['cursor'] }]));
  assert.deepEqual(classify('use a cursor', themes), ['x']);
  assert.equal(themes[0].severity, 'unclassified');
});
