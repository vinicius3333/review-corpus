#!/usr/bin/env node
// Turn ranked comment batches into quote-backed rules with a coding-agent CLI.
// Two passes: extract per batch (parallel), then cluster the rules across batches.
// Quotes are only ever copied by the extract pass; the merge pass moves ids, never text.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { corpusPaths, formatInteger, parseCliArgs, splitRepo } from './lib/cli.mjs';
import { extractJson, getProvider, mapWithLimit } from './lib/provider.mjs';

const USAGE = `Usage: node scripts/synthesize.mjs --repo owner/name [options]

Options:
  --repo <owner/name>   Repository whose batches to read (required)
  --provider <name>     claude | codex | command   (default: claude)
  --model <name>        Model override for the provider
  --mode <mode>         chunks (model names the themes) | themes (regex taxonomy shards)
  --concurrency <n>     Parallel provider calls (default: 3)
  --only <ids>          Comma-separated batch ids to (re)extract
  --data-dir <path>     Corpus root (default: data)
  --force               Re-extract batches that already have a result
  --no-merge            Skip the clustering pass
  --dry-run             Write the prompts to report/prompts/ and stop

Environment:
  REVIEW_PROVIDER_CMD   Shell command for --provider command (prompt on stdin, text on stdout)`;

const values = parseCliArgs({
  options: {
    repo: { type: 'string' },
    provider: { type: 'string', default: 'claude' },
    model: { type: 'string' },
    mode: { type: 'string', default: 'chunks' },
    concurrency: { type: 'string', default: '3' },
    only: { type: 'string', default: '' },
    'data-dir': { type: 'string', default: 'data' },
    force: { type: 'boolean', default: false },
    'no-merge': { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
  usage: USAGE,
});

const mode = values.mode === 'themes' ? 'themes' : 'chunks';
const { owner, name } = splitRepo(values.repo);
const paths = corpusPaths({ dataDir: values['data-dir'], owner, name });
const batchesDir = resolve(paths.report, 'batches', mode);
if (!existsSync(batchesDir)) {
  process.stderr.write(`No ${mode} batches at ${batchesDir}. Run: node scripts/analyze.mjs --repo ${owner}/${name}\n`);
  process.exit(1);
}

const rulesDir = resolve(paths.report, 'rules', mode);
const promptsDir = resolve(paths.report, 'prompts');
mkdirSync(rulesDir, { recursive: true });
if (values['dry-run']) mkdirSync(promptsDir, { recursive: true });

const only = new Set(
  values.only
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
);

const batchFiles = readdirSync(batchesDir)
  .filter((file) => file.endsWith('.json'))
  .filter((file) => only.size === 0 || only.has(file.replace(/\.json$/, '')))
  .sort();

if (batchFiles.length === 0) {
  process.stderr.write('No batch files matched.\n');
  process.exit(1);
}

const SEVERITY_ORDER = ['blocking', 'should-fix', 'nit', 'question'];

const EXTRACT_SCHEMA = `{
  "rules": [
    {
      "rule": "One imperative sentence a reviewer could apply to a diff.",
      "theme": "Short noun phrase naming the concern, reused verbatim across rules that share it.",
      "rationale": "The consequence the comments describe when the rule is broken.",
      "severity": "blocking | should-fix | nit | question",
      "confidence": "high | medium | low",
      "detect": "How to spot a violation in a diff — a ripgrep pattern or a concrete instruction.",
      "symbols": ["existing helper/component/config the comments say to reuse"],
      "evidence": [{ "id": "comment id from the input", "pr": 0, "author": "login", "url": "comment url", "quote": "verbatim excerpt, 200 chars max" }]
    }
  ],
  "tensions": [{ "about": "what reviewers disagree about", "positions": ["side A", "side B"] }],
  "dropped": { "count": 0, "examples": ["why a comment carried no reusable rule"] }
}`;

const EXTRACT_RULES = `How to work:

1. Read every comment. Group the ones that make the same demand, however differently worded. One demand = one rule, listing every matching comment in "evidence".
2. Every rule must be traceable. Copy each quote verbatim from the input (trim to 200 chars with a trailing ellipsis if longer) and keep its id, pr, author and url. Never write a rule you cannot quote. Never paraphrase inside a quote, and never blend two people's words into one quote.
3. Name the mechanism. A rule must reference the specific symbol, file, folder, config key, API or pattern the comments name — "scope the query by the tenant id in the first match stage", not "be careful with queries". Drop any rule you can only state as a platitude.
4. Speak the team's language. Reuse their nouns and their spelling for domain concepts even when a more standard term exists.
5. Set severity from the consequence the comments describe: blocking (security, permissions, data loss, correctness, cost), should-fix (duplication, structure, missing tests), nit (naming, formatting, style), question (needs a human or product answer rather than a code change).
6. Set confidence: high = 3+ comments or 2+ distinct reviewers; medium = 2 comments; low = a single comment. Keep low-confidence rules — the merge pass decides their fate.
7. Fill "detect" with something mechanical whenever you can: a ripgrep pattern, a file-path shape, an import to look for. Otherwise give a short instruction.
8. Put genuine disagreement in "tensions" instead of picking a winner.
9. Drop praise, scheduling talk, merge chatter, CI noise, and nits about one unique call site. Count them in "dropped" with a few examples.
10. Prefer fewer, sharper rules. Ten quote-backed rules beat thirty restatements.

Return JSON only — no prose before or after.`;

function buildExtractPrompt(batch) {
  const framing =
    mode === 'themes'
      ? `These comments were pre-grouped under the theme "${batch.theme.label}". Use that theme for your rules unless a comment plainly belongs somewhere else.`
      : `The comments are unsorted. You decide what themes exist. Each comment carries a "hints" array from a crude keyword pass — treat it as a weak prior you are free to ignore. Reuse a theme name verbatim across every rule that shares the concern, drawing from this vocabulary when it fits: ${(batch.themeHintVocabulary ?? []).join(', ')}.`;

  return `You distill real code-review feedback into enforceable rules. These are actual review comments from the GitHub repository ${batch.repo}.

${framing}

Return JSON matching this shape exactly:

${EXTRACT_SCHEMA}

${EXTRACT_RULES}

Comments (${batch.comments.length}):

${JSON.stringify(batch.comments, null, 1)}`;
}

function buildMergePrompt(rules) {
  const compact = rules.map((rule) => ({
    id: rule.id,
    rule: rule.rule,
    theme: rule.theme,
    severity: rule.severity,
    comments: rule.evidence?.length ?? 0,
    sample: (rule.evidence?.[0]?.quote ?? '').slice(0, 160),
  }));

  return `You are consolidating rules that several independent passes extracted from one repository's code-review history (${owner}/${name}). Different passes saw different comments, so the same demand appears more than once under different wording.

Return JSON only, matching this shape:

{
  "groups": [
    {
      "rule": "The sharpest imperative statement of the demand — reuse the best member's wording rather than inventing new phrasing.",
      "theme": "Canonical theme name for this group.",
      "severity": "blocking | should-fix | nit | question",
      "members": ["rule ids that make this same demand"],
      "rationale": "One sentence on the consequence of breaking it.",
      "note": "Optional: a caveat or scope limit the members disagree on."
    }
  ],
  "themeOrder": ["themes ranked by how much of this team's review effort they absorb, most first"]
}

Rules:

1. Every input id must appear in exactly one group. A rule with no duplicate becomes a group of one.
2. Merge only genuine duplicates — the same demand about the same mechanism. Two rules about different mechanisms stay separate even under one theme.
3. Never write a quote or invent a citation: you move ids, not text.
4. Collapse near-synonym themes into one canonical name.
5. Rank "themeOrder" by review effort: how many rules and comments the theme carries, weighted toward blocking severity.

Rules to consolidate (${compact.length}):

${JSON.stringify(compact, null, 1)}`;
}

let provider;
try {
  provider = getProvider(values.provider);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exit(2);
}
const model = values.model ?? provider.defaultModel;
const concurrency = Math.max(1, Number.parseInt(values.concurrency, 10) || 3);

process.stdout.write(
  `Extracting rules from ${batchFiles.length} ${mode} batches of ${owner}/${name} via ${values.provider}${model ? ` (${model})` : ''}, concurrency ${concurrency}\n`,
);

const batchResults = await mapWithLimit(batchFiles, concurrency, async (file) => {
  const batchId = file.replace(/\.json$/, '');
  const target = resolve(rulesDir, file);
  const batch = JSON.parse(readFileSync(resolve(batchesDir, file), 'utf8'));
  const prompt = buildExtractPrompt(batch);

  if (values['dry-run']) {
    writeFileSync(resolve(promptsDir, `${mode}-${batchId}.txt`), prompt);
    process.stderr.write(`  prompt written: ${batchId}\n`);
    return null;
  }
  if (!values.force && existsSync(target)) {
    process.stderr.write(`  cached: ${batchId}\n`);
    return JSON.parse(readFileSync(target, 'utf8'));
  }

  const started = Date.now();
  try {
    const parsed = extractJson(await provider.complete({ prompt, model }));
    const result = {
      batch: batchId,
      commentsRead: batch.comments.length,
      rules: (parsed.rules ?? []).map((rule, index) => ({ ...rule, id: `${batchId}#${index + 1}` })),
      tensions: parsed.tensions ?? [],
      dropped: parsed.dropped ?? null,
    };
    writeFileSync(target, `${JSON.stringify(result, null, 2)}\n`);
    process.stderr.write(`  ${batchId}: ${result.rules.length} rules in ${Math.round((Date.now() - started) / 1000)}s\n`);
    return result;
  } catch (error) {
    process.stderr.write(`  ${batchId}: FAILED: ${error.message}\n`);
    return { batch: batchId, rules: [], tensions: [], error: error.message };
  }
});

if (values['dry-run']) {
  process.stdout.write(`\nPrompts in ${promptsDir}. Inspect one, then rerun without --dry-run.\n`);
  process.exit(0);
}

const batches = batchResults.filter(Boolean);
const failures = batches.filter((batch) => batch.error);
const extracted = batches.flatMap((batch) => batch.rules ?? []);
const byId = new Map(extracted.map((rule) => [rule.id, rule]));

function severityRank(severity) {
  const index = SEVERITY_ORDER.indexOf(severity);
  return index === -1 ? SEVERITY_ORDER.length : index;
}

function unionEvidence(rules) {
  const seen = new Map();
  for (const rule of rules) {
    for (const item of rule.evidence ?? []) {
      const key = item.url ?? `${item.pr}:${item.author}:${String(item.quote).slice(0, 40)}`;
      if (!seen.has(key)) seen.set(key, item);
    }
  }
  return [...seen.values()];
}

function buildGroup({ rule, theme, severity, rationale, note, members }) {
  const memberRules = members.map((id) => byId.get(id)).filter(Boolean);
  const evidence = unionEvidence(memberRules);
  const reviewers = [...new Set(evidence.map((item) => item.author).filter(Boolean))];
  return {
    rule,
    theme,
    severity,
    rationale: rationale ?? memberRules[0]?.rationale ?? null,
    note: note ?? null,
    detect: memberRules.find((member) => member.detect)?.detect ?? null,
    symbols: [...new Set(memberRules.flatMap((member) => member.symbols ?? []))],
    mentions: evidence.length,
    reviewers,
    confidence: evidence.length >= 3 || reviewers.length >= 2 ? 'high' : evidence.length === 2 ? 'medium' : 'low',
    members,
    evidence,
  };
}

let groups;
let themeOrder = [];

if (values['no-merge'] || extracted.length === 0) {
  groups = extracted.map((rule) =>
    buildGroup({
      rule: rule.rule,
      theme: rule.theme ?? 'unclassified',
      severity: rule.severity ?? 'should-fix',
      rationale: rule.rationale,
      members: [rule.id],
    }),
  );
} else {
  process.stdout.write(`\nClustering ${extracted.length} extracted rules\n`);
  try {
    const merged = extractJson(await provider.complete({ prompt: buildMergePrompt(extracted), model }));
    themeOrder = merged.themeOrder ?? [];
    const claimed = new Set();
    groups = (merged.groups ?? []).map((group) => {
      const members = (group.members ?? []).filter((id) => byId.has(id) && !claimed.has(id));
      members.forEach((id) => claimed.add(id));
      return buildGroup({
        rule: group.rule,
        theme: group.theme ?? 'unclassified',
        severity: group.severity ?? 'should-fix',
        rationale: group.rationale,
        note: group.note,
        members,
      });
    });
    // Nothing may be lost in the merge: anything the model forgot survives as its own group.
    const orphans = extracted.filter((rule) => !claimed.has(rule.id));
    for (const rule of orphans) {
      groups.push(
        buildGroup({
          rule: rule.rule,
          theme: rule.theme ?? 'unclassified',
          severity: rule.severity ?? 'should-fix',
          rationale: rule.rationale,
          members: [rule.id],
        }),
      );
    }
    groups = groups.filter((group) => group.members.length > 0);
    if (orphans.length > 0) process.stderr.write(`  ${orphans.length} rule(s) kept unmerged\n`);
  } catch (error) {
    process.stderr.write(`  merge FAILED: ${error.message}\n  falling back to unmerged rules\n`);
    groups = extracted.map((rule) =>
      buildGroup({
        rule: rule.rule,
        theme: rule.theme ?? 'unclassified',
        severity: rule.severity ?? 'should-fix',
        rationale: rule.rationale,
        members: [rule.id],
      }),
    );
  }
}

const themeWeight = new Map();
for (const group of groups) {
  const weight = group.mentions * (group.severity === 'blocking' ? 2 : 1);
  themeWeight.set(group.theme, (themeWeight.get(group.theme) ?? 0) + weight);
}
const rankedThemeNames = [
  ...themeOrder.filter((theme) => themeWeight.has(theme)),
  ...[...themeWeight.entries()]
    .filter(([theme]) => !themeOrder.includes(theme))
    .sort((a, b) => b[1] - a[1])
    .map(([theme]) => theme),
];

groups.sort(
  (a, b) =>
    rankedThemeNames.indexOf(a.theme) - rankedThemeNames.indexOf(b.theme) ||
    severityRank(a.severity) - severityRank(b.severity) ||
    b.mentions - a.mentions,
);

const report = {
  repo: `${owner}/${name}`,
  mode,
  provider: values.provider,
  model,
  synthesizedAt: new Date().toISOString(),
  batchesRead: batches.length,
  commentsRead: batches.reduce((total, batch) => total + (batch.commentsRead ?? 0), 0),
  extractedRules: extracted.length,
  ruleCount: groups.length,
  themeOrder: rankedThemeNames,
  failures: failures.map((batch) => ({ batch: batch.batch, error: batch.error })),
  tensions: batches.flatMap((batch) => batch.tensions ?? []),
  dropped: batches.map((batch) => batch.dropped).filter(Boolean),
  // Kept flat under `themes` so verify.mjs walks one shape for every mode.
  themes: rankedThemeNames.map((theme) => ({
    theme,
    rules: groups.filter((group) => group.theme === theme),
  })),
};

writeFileSync(resolve(paths.report, 'rules.json'), `${JSON.stringify(report, null, 2)}\n`);

function renderRule(group) {
  const lines = [`- **${group.rule}**  \`${group.severity}\` · ${group.mentions} comment(s) · ${group.confidence} confidence`];
  if (group.rationale) lines.push(`  - why: ${group.rationale}`);
  if (group.note) lines.push(`  - caveat: ${group.note}`);
  if (group.detect) lines.push(`  - detect: ${group.detect}`);
  if (group.symbols.length) lines.push(`  - reuse: ${group.symbols.map((symbol) => `\`${symbol}\``).join(', ')}`);
  for (const item of group.evidence) {
    lines.push(`  - \`${item.author}\` #${item.pr}: "${String(item.quote).replaceAll('\n', ' ')}"`);
  }
  return lines.join('\n');
}

const markdown = [
  `# Rules mined from ${owner}/${name}`,
  '',
  `${formatInteger(groups.length)} quote-backed rules over ${formatInteger(report.commentsRead)} candidate comments, ` +
    `${mode} mode, ${values.provider}${model ? ` (${model})` : ''}, ${report.synthesizedAt.slice(0, 10)}.`,
  '',
  failures.length ? `> Failed batches: ${failures.map((batch) => batch.batch).join(', ')}` : '',
  '',
  ...report.themes.flatMap(({ theme, rules }) =>
    rules.length === 0
      ? []
      : [
          `## ${theme}`,
          '',
          `${rules.length} rule(s) · ${rules.reduce((total, rule) => total + rule.mentions, 0)} comments`,
          '',
          ...rules.map((rule) => `${renderRule(rule)}\n`),
        ],
  ),
  report.tensions.length ? '## Tensions' : '',
  report.tensions.length ? '' : '',
  ...report.tensions.map((tension) => `- ${tension.about}: ${(tension.positions ?? []).join(' vs ')}`),
  '',
].join('\n');

writeFileSync(resolve(paths.report, 'rules.md'), `${markdown}\n`);

const severityCounts = new Map(SEVERITY_ORDER.map((severity) => [severity, 0]));
for (const group of groups) severityCounts.set(group.severity, (severityCounts.get(group.severity) ?? 0) + 1);

process.stdout.write(
  [
    `\n${formatInteger(groups.length)} rules across ${rankedThemeNames.length} themes (from ${formatInteger(extracted.length)} extracted)`,
    ...SEVERITY_ORDER.map((severity) => `  ${severity.padEnd(11)} ${formatInteger(severityCounts.get(severity) ?? 0)}`),
    `\n  ${resolve(paths.report, 'rules.md')}`,
    `  ${resolve(paths.report, 'rules.json')}`,
    failures.length ? `\n${failures.length} batch(es) failed, rerun with --only ${failures.map((b) => b.batch).join(',')}` : '',
    `\nNext: node scripts/verify.mjs --repo ${owner}/${name} --annotate`,
  ]
    .filter(Boolean)
    .join('\n') + '\n',
);
