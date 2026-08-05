const FENCED_BLOCK = /```[\s\S]*?```/g;
const QUOTED_LINE = /^\s*>.*$/gm;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const IMAGE_OR_LINK = /!?\[[^\]]*\]\([^)]*\)/g;
const CODE_SPAN = /`([^`\n]{1,80})`/g;
const PERMALINK = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/blob\/[^\s)]+/g;
const IDENTIFIER = /^[A-Za-z_$][\w$.]*(\(\))?$/;

const ACKNOWLEDGEMENT =
  /^(done|ok(ay)?|fixed|thanks?|thank you|ty|lgtm|nice|nice one|good catch|agreed|agree|yes|yep|no|nope|sure|right|true|same|makes sense|my bad|got it|will do|removed|updated|reverted|resolved|adjusted|d+one)\b[\s.!)*_~👍👌🙏✅😄🚀]*$/i;

const PRESCRIPTIVE =
  /\b(we (should|shouldn't|don't|do not|already|need|can't|cannot)|you (should|shouldn't|can|could|need)|please|instead of|instead\b|rather than|prefer|avoid|always|never|must|it already|already (exists|handles|does)|there is already|why (is|are|isn't|aren't|do|does|don't|not)|can we|could we|could you|what (about|happens)|is (this|it) needed|do we need|make it|move (this|it)|extract|rename|reuse|remove|add a|use (a|an|the)\b)/i;

const IMPERATIVE_START =
  /^(use|move|extract|rename|remove|add|replace|split|prefer|avoid|wrap|inline|revert|drop|check|validate|scope|project|batch|cache|memoize|handle|guard|fix|delete|create)\b/i;

export function stripNoise(body) {
  return String(body ?? '')
    .replace(HTML_COMMENT, ' ')
    .replace(FENCED_BLOCK, ' ')
    .replace(QUOTED_LINE, ' ')
    .replace(IMAGE_OR_LINK, ' ')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function isAcknowledgement(prose) {
  if (!prose) return true;
  if (prose.length <= 2) return true;
  return ACKNOWLEDGEMENT.test(prose.replace(/\s+/g, ' ').trim());
}

export function hasSuggestionBlock(body) {
  return /```suggestion/i.test(String(body ?? ''));
}

export function codeSpans(body) {
  const found = [];
  for (const match of String(body ?? '').matchAll(CODE_SPAN)) {
    const token = match[1].trim();
    if (IDENTIFIER.test(token) && token.length > 2 && !/^\d/.test(token)) found.push(token.replace(/\(\)$/, ''));
  }
  return found;
}

export function permalinks(body) {
  return [...String(body ?? '').matchAll(PERMALINK)].map((match) => match[0]);
}

export function quoteScore({ prose, body }) {
  if (isAcknowledgement(prose)) return 0;
  let score = 1;
  if (PRESCRIPTIVE.test(prose)) score += 3;
  if (IMPERATIVE_START.test(prose)) score += 2;
  if (prose.includes('?')) score += 2;
  if (codeSpans(body).length > 0) score += 1;
  if (hasSuggestionBlock(body)) score += 1;
  if (prose.length >= 40 && prose.length <= 400) score += 2;
  if (prose.length > 900) score -= 2;
  return Math.max(score, 0);
}

export function oneLine(prose, limit = 240) {
  const flat = prose.replace(/\s*\n+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1).trimEnd()}…`;
}

export function phraseKey(prose) {
  return prose
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function topEntries(counter, limit) {
  return [...counter.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
}

export function bump(counter, key, amount = 1) {
  counter.set(key, (counter.get(key) ?? 0) + amount);
}
