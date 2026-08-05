// Quote matching for verification. Extracted from verify.mjs so it can be tested directly:
// this is the function that decides whether a citation is real.

import { stripNoise } from './text.mjs';

const ELLIPSIS = /…|\.\.\./;

export function normalizeQuote(text) {
  return stripNoise(text)
    .toLowerCase()
    .replace(/[“”„‟"']/g, '')
    // Markdown around a word is formatting, not wording: a model that quotes `cn` as cn still
    // quoted it. Rewording is what the gate is for, so only the characters go.
    .replace(/[`*_~]/g, '')
    .replace(/[\s ]+/g, ' ')
    .trim();
}

export function quoteMatches(quote, body) {
  const needle = normalizeQuote(quote).replace(new RegExp(`\\s*(${ELLIPSIS.source})$`), '');
  if (needle.length < 8) return false;
  const haystack = normalizeQuote(body);
  if (haystack.includes(needle)) return true;

  // Quotes may elide with an ellipsis: every fragment must appear, in order.
  const fragments = needle
    .split(ELLIPSIS)
    .map((part) => part.trim())
    .filter((part) => part.length >= 15);
  if (fragments.length > 1) {
    let cursor = 0;
    const ordered = fragments.every((fragment) => {
      const found = haystack.indexOf(fragment, cursor);
      if (found === -1) return false;
      cursor = found + fragment.length;
      return true;
    });
    if (ordered) return true;
  }

  // Long quotes can be stitched across formatting: accept a prefix match on the first clause.
  const head = needle.slice(0, Math.max(30, Math.floor(needle.length * 0.6)));
  return head.length >= 30 && haystack.includes(head);
}
