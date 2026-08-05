#!/usr/bin/env node
// Check every quote in rules.json against the mined corpus.
// A rule you cannot quote is a rule you cannot cite. This gate keeps the skill honest.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { corpusPaths, formatInteger, parseCliArgs, splitRepo } from './lib/cli.mjs';
import { quoteMatches } from './lib/quotes.mjs';

const USAGE = `Usage: node scripts/verify.mjs --repo owner/name [options]

Options:
  --repo <owner/name>   Repository whose rules to verify (required)
  --data-dir <path>     Corpus root (default: data)
  --annotate            Write verification flags back into rules.json
  --min-ratio <0-1>     Fail unless this share of quotes verifies (default: 0.95)`;

const values = parseCliArgs({
  options: {
    repo: { type: 'string' },
    'data-dir': { type: 'string', default: 'data' },
    annotate: { type: 'boolean', default: false },
    'min-ratio': { type: 'string', default: '0.95' },
  },
  usage: USAGE,
});

const { owner, name } = splitRepo(values.repo);
const paths = corpusPaths({ dataDir: values['data-dir'], owner, name });
const rulesPath = resolve(paths.report, 'rules.json');
if (!existsSync(rulesPath)) {
  process.stderr.write(`No rules at ${rulesPath}. Run: node scripts/synthesize.mjs --repo ${owner}/${name}\n`);
  process.exit(1);
}

function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

const corpus = [...readJsonl(paths.comments), ...readJsonl(paths.reviews)];
const byUrl = new Map();
const byPrAuthor = new Map();
for (const record of corpus) {
  if (record.url) byUrl.set(record.url, record);
  const key = `${record.pr}:${record.author}`;
  if (!byPrAuthor.has(key)) byPrAuthor.set(key, []);
  byPrAuthor.get(key).push(record);
}

function verifyEvidence(item) {
  const direct = item.url ? byUrl.get(item.url) : null;
  if (direct) {
    if (quoteMatches(item.quote, direct.body)) return { status: 'verified', via: 'url' };
    return { status: 'quote-mismatch', via: 'url' };
  }
  const candidates = byPrAuthor.get(`${item.pr}:${item.author}`) ?? [];
  if (candidates.length === 0) return { status: 'no-such-comment', via: 'pr+author' };
  if (candidates.some((record) => quoteMatches(item.quote, record.body))) return { status: 'verified', via: 'pr+author' };
  return { status: 'quote-mismatch', via: 'pr+author' };
}

const report = JSON.parse(readFileSync(rulesPath, 'utf8'));
const failures = [];
let checked = 0;
let verified = 0;
let rulesWithoutEvidence = 0;
let rulesFullyVerified = 0;

for (const theme of report.themes ?? []) {
  for (const rule of theme.rules ?? []) {
    const evidence = rule.evidence ?? [];
    if (evidence.length === 0) {
      rulesWithoutEvidence += 1;
      failures.push({ theme: theme.theme, rule: rule.rule, status: 'no-evidence' });
      if (values.annotate) rule.verified = false;
      continue;
    }
    let ruleOk = true;
    for (const item of evidence) {
      const result = verifyEvidence(item);
      checked += 1;
      if (result.status === 'verified') verified += 1;
      else {
        ruleOk = false;
        failures.push({
          theme: theme.theme,
          rule: rule.rule,
          pr: item.pr,
          author: item.author,
          status: result.status,
          quote: String(item.quote ?? '').slice(0, 120),
        });
      }
      if (values.annotate) item.verified = result.status === 'verified';
    }
    if (values.annotate) rule.verified = ruleOk;
    if (ruleOk) rulesFullyVerified += 1;
  }
}

if (values.annotate) {
  report.verification = { checked, verified, failures: failures.length, verifiedAt: new Date().toISOString() };
  writeFileSync(rulesPath, `${JSON.stringify(report, null, 2)}\n`);
}

const ratio = checked === 0 ? 0 : verified / checked;
const minRatio = Number.parseFloat(values['min-ratio']);

process.stdout.write(
  [
    `Quotes checked      ${formatInteger(checked)}`,
    `Verified            ${formatInteger(verified)} (${(ratio * 100).toFixed(1)}%)`,
    `Rules fully backed  ${formatInteger(rulesFullyVerified)}`,
    rulesWithoutEvidence ? `Rules with no evidence ${formatInteger(rulesWithoutEvidence)}` : null,
  ]
    .filter(Boolean)
    .join('\n') + '\n',
);

if (failures.length > 0) {
  process.stdout.write(`\n${failures.length} problem(s), drop or re-source these rules:\n`);
  for (const failure of failures.slice(0, 40)) {
    process.stdout.write(
      `  [${failure.status}] ${failure.theme} · ${failure.rule}\n` +
        (failure.quote ? `      quote: "${failure.quote}"\n` : ''),
    );
  }
  if (failures.length > 40) process.stdout.write(`  … ${failures.length - 40} more\n`);
}

if (checked === 0 || ratio < minRatio) {
  process.stderr.write(`\nVerification below --min-ratio ${minRatio}. Re-run synthesize for the failing themes.\n`);
  process.exit(1);
}
