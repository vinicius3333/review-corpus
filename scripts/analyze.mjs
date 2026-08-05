#!/usr/bin/env node
// Rank a mined corpus: who reviews, what they raise, which comments carry a rule.
// Deterministic pass. Writes report/*.{md,json} plus report/batches/*.json for the LLM stage.

import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { corpusPaths, formatInteger, parseCliArgs, splitRepo } from './lib/cli.mjs';
import { loadThemes, classify } from './lib/themes.mjs';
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
} from './lib/text.mjs';

const USAGE = `Usage: node scripts/analyze.mjs --repo owner/name [options]

Options:
  --repo <owner/name>   Repository whose corpus to analyze (required)
  --themes <path>       Theme taxonomy JSON (default: config/themes.json)
  --data-dir <path>     Corpus root (default: data)
  --per-theme <n>       Candidate comments kept per theme batch (default: 60)
  --chunk <n>           Candidate comments per chunk batch (default: 40)
  --min-score <n>       Minimum quote score to keep a comment (default: 3)
  --exclude <logins>    Comma-separated logins to drop (on top of bot detection)

Writes two batch families for the LLM stage:
  batches/chunks/*.json   every candidate, taxonomy-free: the model names the themes
  batches/themes/*.json   candidates pre-sharded by the regex taxonomy`;

const values = parseCliArgs({
  options: {
    repo: { type: 'string' },
    themes: { type: 'string', default: 'config/themes.json' },
    'data-dir': { type: 'string', default: 'data' },
    'per-theme': { type: 'string', default: '60' },
    chunk: { type: 'string', default: '40' },
    'min-score': { type: 'string', default: '3' },
    exclude: { type: 'string', default: '' },
  },
  usage: USAGE,
});

const { owner, name } = splitRepo(values.repo);
const paths = corpusPaths({ dataDir: values['data-dir'], owner, name });
if (!existsSync(paths.comments) || readFileSync(paths.comments, 'utf8').trim() === '') {
  process.stderr.write(`No corpus at ${paths.comments}. Run: node scripts/mine.mjs --repo ${owner}/${name}\n`);
  process.exit(1);
}

const themes = loadThemes(resolve(process.cwd(), values.themes));
const perTheme = Number.parseInt(values['per-theme'], 10);
const chunkSize = Math.max(5, Number.parseInt(values.chunk, 10) || 40);
const minScore = Number.parseInt(values['min-score'], 10);
const excluded = new Set(
  values.exclude
    .split(',')
    .map((login) => login.trim())
    .filter(Boolean),
);

function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

const prs = readJsonl(paths.prs);
const reviews = readJsonl(paths.reviews);
const comments = readJsonl(paths.comments);
const state = existsSync(paths.state) ? JSON.parse(readFileSync(paths.state, 'utf8')) : {};

const isHuman = (record) => !record.isBot && record.author && !excluded.has(record.author);

// ---------- reviewer table ----------

const people = new Map();
function person(login) {
  if (!people.has(login)) {
    people.set(login, {
      login,
      prsAuthored: 0,
      reviewsSubmitted: 0,
      changesRequested: 0,
      approvals: 0,
      inlineComments: 0,
      conversationComments: 0,
      themeCounts: new Map(),
    });
  }
  return people.get(login);
}

for (const pr of prs) if (!pr.authorIsBot && pr.author) person(pr.author).prsAuthored += 1;

for (const review of reviews) {
  if (!isHuman(review)) continue;
  const entry = person(review.author);
  entry.reviewsSubmitted += 1;
  if (review.state === 'CHANGES_REQUESTED') entry.changesRequested += 1;
  if (review.state === 'APPROVED') entry.approvals += 1;
}

// ---------- comment pass ----------

const themeBuckets = new Map(themes.map((theme) => [theme.id, []]));
themeBuckets.set('unclassified', []);
const phraseCounts = new Map();
const phraseExample = new Map();
const symbolCounts = new Map();
const pathCounts = new Map();
const precedentLinks = new Map();
const botFindings = [];

let humanFeedback = 0;
let acknowledgements = 0;
let shortComments = 0;

const reviewBodies = reviews
  .filter((review) => isHuman(review) && stripNoise(review.body).length > 0)
  .map((review) => ({ ...review, kind: 'review-body' }));

for (const record of [...comments, ...reviewBodies]) {
  const prose = stripNoise(record.body);
  if (record.isBot) {
    if (prose.length >= 40) botFindings.push({ ...record, prose });
    continue;
  }
  if (!isHuman(record) || record.isSelf || prose.length === 0) continue;
  humanFeedback += 1;
  // Acknowledgements are checked before length, since most of them ("lgtm", "done") are shorter
  // than the floor. A short comment that is not an acknowledgement ("Why?") is real feedback,
  // counted separately rather than silently folded in.
  if (isAcknowledgement(prose)) {
    acknowledgements += 1;
    continue;
  }
  if (prose.length < 10) {
    shortComments += 1;
    continue;
  }

  const entry = person(record.author);
  if (record.kind === 'inline') entry.inlineComments += 1;
  else entry.conversationComments += 1;

  const hits = classify(prose, themes);
  for (const themeId of hits) bump(entry.themeCounts, themeId);
  if (prose.length <= 90) {
    const key = phraseKey(prose);
    if (key) {
      bump(phraseCounts, key);
      if (!phraseExample.has(key)) phraseExample.set(key, record);
    }
  }
  for (const symbol of new Set(codeSpans(record.body))) bump(symbolCounts, symbol);
  if (record.path) bump(pathCounts, record.path);
  for (const link of permalinks(record.body)) bump(precedentLinks, link);

  const score = quoteScore({ prose, body: record.body });
  if (score < minScore) continue;
  const candidate = {
    score,
    pr: record.pr,
    prAuthor: record.prAuthor,
    author: record.author,
    kind: record.kind,
    path: record.path ?? null,
    line: record.line ?? null,
    url: record.url,
    createdAt: record.createdAt,
    isSuggestion: hasSuggestionBlock(record.body),
    hints: hits,
    prose,
  };
  const targets = hits.length > 0 ? hits : ['unclassified'];
  for (const themeId of targets) themeBuckets.get(themeId).push(candidate);
}

// Keep the strongest candidates per theme while spreading them across reviewers,
// so one prolific voice cannot crowd out the rest of the team.
function selectCandidates(candidates, limit) {
  const byAuthor = new Map();
  for (const candidate of [...candidates].sort((a, b) => b.score - a.score || a.pr - b.pr)) {
    if (!byAuthor.has(candidate.author)) byAuthor.set(candidate.author, []);
    byAuthor.get(candidate.author).push(candidate);
  }
  const queues = [...byAuthor.values()];
  const selected = [];
  let progress = true;
  while (selected.length < limit && progress) {
    progress = false;
    for (const queue of queues) {
      if (queue.length === 0) continue;
      selected.push(queue.shift());
      progress = true;
      if (selected.length >= limit) break;
    }
  }
  return selected;
}

const rankedThemes = [...themeBuckets.entries()]
  .map(([id, candidates]) => {
    const theme = themes.find((entry) => entry.id === id);
    const mentions = candidates.length;
    return {
      id,
      label: theme?.label ?? 'Unclassified',
      severity: theme?.severity ?? 'unclassified',
      mentions,
      reviewers: [...new Set(candidates.map((candidate) => candidate.author))].sort(),
      prs: [...new Set(candidates.map((candidate) => candidate.pr))].length,
      candidates: selectCandidates(candidates, perTheme),
    };
  })
  .filter((theme) => theme.mentions > 0)
  .sort((a, b) => b.mentions - a.mentions);

// ---------- outputs ----------

const batchesDir = resolve(paths.report, 'batches');
const chunksDir = resolve(batchesDir, 'chunks');
const themeBatchesDir = resolve(batchesDir, 'themes');
mkdirSync(chunksDir, { recursive: true });
mkdirSync(themeBatchesDir, { recursive: true });

// One id per candidate comment, stable across both batch families, so the merge
// stage can union evidence without a model ever retyping a quote.
const everyCandidate = [...new Map(rankedThemes.flatMap((theme) => theme.candidates).map((c) => [c.url, c])).values()];
const orderedCandidates = selectCandidates(everyCandidate, everyCandidate.length);
orderedCandidates.forEach((candidate, index) => {
  candidate.id = `c${String(index + 1).padStart(4, '0')}`;
});

const chunkCount = Math.max(1, Math.ceil(orderedCandidates.length / chunkSize));
for (let index = 0; index < chunkCount; index += 1) {
  const slice = orderedCandidates.slice(index * chunkSize, (index + 1) * chunkSize);
  if (slice.length === 0) continue;
  const label = `chunk-${String(index + 1).padStart(3, '0')}`;
  writeFileSync(
    resolve(chunksDir, `${label}.json`),
    `${JSON.stringify(
      {
        repo: `${owner}/${name}`,
        batch: label,
        of: chunkCount,
        themeHintVocabulary: themes.map((theme) => theme.label),
        comments: slice.map((candidate) => ({
          id: candidate.id,
          pr: candidate.pr,
          author: candidate.author,
          path: candidate.path,
          url: candidate.url,
          isSuggestion: candidate.isSuggestion,
          hints: candidate.hints,
          body: candidate.prose.slice(0, 1500),
        })),
      },
      null,
      2,
    )}\n`,
  );
}

for (const theme of rankedThemes) {
  writeFileSync(
    resolve(themeBatchesDir, `${theme.id}.json`),
    `${JSON.stringify(
      {
        repo: `${owner}/${name}`,
        theme: { id: theme.id, label: theme.label, severity: theme.severity },
        mentions: theme.mentions,
        distinctPrs: theme.prs,
        reviewers: theme.reviewers,
        comments: theme.candidates.map((candidate) => ({
          id: candidate.id,
          pr: candidate.pr,
          author: candidate.author,
          path: candidate.path,
          url: candidate.url,
          isSuggestion: candidate.isSuggestion,
          body: candidate.prose.slice(0, 1500),
        })),
      },
      null,
      2,
    )}\n`,
  );
}

const reviewerRows = [...people.values()]
  .map((entry) => ({
    login: entry.login,
    prsAuthored: entry.prsAuthored,
    reviewsSubmitted: entry.reviewsSubmitted,
    approvals: entry.approvals,
    changesRequested: entry.changesRequested,
    changesRequestedRate: entry.reviewsSubmitted ? entry.changesRequested / entry.reviewsSubmitted : 0,
    inlineComments: entry.inlineComments,
    conversationComments: entry.conversationComments,
    commentsPerReview: entry.reviewsSubmitted
      ? (entry.inlineComments + entry.conversationComments) / entry.reviewsSubmitted
      : 0,
    topThemes: topEntries(entry.themeCounts, 6).map(([id, count]) => ({ id, count })),
  }))
  .sort((a, b) => b.inlineComments - a.inlineComments || b.reviewsSubmitted - a.reviewsSubmitted);

const repeatedPhrases = topEntries(phraseCounts, 40)
  .filter(([, count]) => count > 1)
  .map(([key, count]) => {
    const example = phraseExample.get(key);
    return { phrase: oneLine(stripNoise(example.body), 90), count, author: example.author, pr: example.pr };
  });

const summary = {
  repo: `${owner}/${name}`,
  window: { since: state.since ?? null, minedAt: state.minedAt ?? null },
  totals: {
    prs: prs.length,
    prsWithChangesRequested: prs.filter((pr) => pr.changesRequestedCount > 0).length,
    reviews: reviews.filter(isHuman).length,
    humanFeedbackItems: humanFeedback,
    acknowledgements,
    shortComments,
    substantiveFeedback: humanFeedback - acknowledgements - shortComments,
    botComments: comments.filter((comment) => comment.isBot).length,
  },
  reviewers: reviewerRows,
  themes: rankedThemes.map(({ candidates, ...theme }) => ({ ...theme, kept: candidates.length })),
  repeatedPhrases,
  namedSymbols: topEntries(symbolCounts, 60).map(([symbol, count]) => ({ symbol, count })),
  hottestPaths: topEntries(pathCounts, 30).map(([path, count]) => ({ path, count })),
  precedentLinks: topEntries(precedentLinks, 20).map(([url, count]) => ({ url, count })),
  botFindingSample: botFindings.slice(0, 40).map((finding) => ({
    pr: finding.pr,
    author: finding.author,
    url: finding.url,
    body: oneLine(finding.prose, 300),
  })),
};

writeFileSync(resolve(paths.report, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);

function table(header, rows) {
  const lines = [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`];
  for (const row of rows) lines.push(`| ${row.join(' | ')} |`);
  return lines.join('\n');
}

const markdown = [
  `# Review corpus: ${owner}/${name}`,
  '',
  `PRs created since **${summary.window.since ?? 'n/a'}**, mined ${summary.window.minedAt ?? 'n/a'}.`,
  '',
  `- ${formatInteger(summary.totals.prs)} pull requests, ${formatInteger(summary.totals.prsWithChangesRequested)} of them drew CHANGES_REQUESTED`,
  `- ${formatInteger(summary.totals.reviews)} human reviews`,
  `- ${formatInteger(summary.totals.substantiveFeedback)} substantive human comments ` +
    `(${formatInteger(summary.totals.acknowledgements)} acknowledgements and ` +
    `${formatInteger(summary.totals.shortComments)} one-word comments dropped)`,
  `- ${formatInteger(summary.totals.botComments)} bot comments, kept separate`,
  '',
  '## Who reviews',
  '',
  table(
    ['Person', 'PRs authored', 'Reviews', 'Inline comments', 'PR-thread comments', 'Comments/review', 'CHANGES_REQUESTED'],
    reviewerRows.map((row) => [
      `\`${row.login}\``,
      formatInteger(row.prsAuthored),
      formatInteger(row.reviewsSubmitted),
      formatInteger(row.inlineComments),
      formatInteger(row.conversationComments),
      row.commentsPerReview.toFixed(2),
      `${(row.changesRequestedRate * 100).toFixed(1)}%`,
    ]),
  ),
  '',
  '## Themes, ranked by how often the team raises them',
  '',
  table(
    ['Rank', 'Theme', 'Severity', 'Rule-bearing comments', 'Distinct PRs', 'Reviewers', 'Batch file'],
    rankedThemes.map((theme, index) => [
      String(index + 1),
      theme.label,
      theme.severity,
      formatInteger(theme.mentions),
      formatInteger(theme.prs),
      theme.reviewers.length ? theme.reviewers.map((login) => `\`${login}\``).join(' ') : '-',
      `\`report/batches/themes/${theme.id}.json\``,
    ]),
  ),
  '',
  '## Comments the team repeats verbatim',
  '',
  repeatedPhrases.length
    ? table(
        ['Count', 'Comment', 'Example'],
        repeatedPhrases.map((entry) => [
          String(entry.count),
          entry.phrase.replaceAll('|', '\\|'),
          `\`${entry.author}\` #${entry.pr}`,
        ]),
      )
    : '_No comment text repeated more than once._',
  '',
  '## Symbols reviewers name in comments',
  '',
  'A symbol named often is something the team expects you to reuse. Search for it before writing your own.',
  '',
  summary.namedSymbols.map((entry) => `\`${entry.symbol}\` ×${entry.count}`).join(' · ') || '_none_',
  '',
  '## Files that draw the most comments',
  '',
  summary.hottestPaths.length
    ? table(
        ['Comments', 'Path'],
        summary.hottestPaths.map((entry) => [String(entry.count), `\`${entry.path}\``]),
      )
    : '_none_',
  '',
  '## Next step',
  '',
  `\`\`\`
node scripts/synthesize.mjs --repo ${owner}/${name} --provider claude
\`\`\``,
  '',
].join('\n');

writeFileSync(resolve(paths.report, 'summary.md'), `${markdown}\n`);

process.stdout.write(
  [
    `Analyzed ${formatInteger(summary.totals.prs)} PRs / ${formatInteger(summary.totals.substantiveFeedback)} substantive comments`,
    `  ${resolve(paths.report, 'summary.md')}`,
    `  ${resolve(paths.report, 'summary.json')}`,
    `  ${formatInteger(orderedCandidates.length)} rule-bearing candidates → ${chunkCount} chunk batches, ${rankedThemes.length} theme batches`,
    `\nTop themes: ${rankedThemes
      .slice(0, 5)
      .map((theme) => `${theme.label} (${theme.mentions})`)
      .join(' · ')}`,
    `\nNext: node scripts/synthesize.mjs --repo ${owner}/${name} --provider claude`,
  ].join('\n') + '\n',
);
