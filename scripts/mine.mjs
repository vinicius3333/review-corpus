#!/usr/bin/env node
// Mine a GitHub repository's pull requests into a local review corpus.
// Reads nothing but the GitHub API; writes JSONL under data/<owner>__<name>/raw/.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { actorOf, assertGhReady, graphql, isBot } from './lib/gh.mjs';
import { corpusPaths, formatInteger, parseCliArgs, splitRepo } from './lib/cli.mjs';

const USAGE = `Usage: node scripts/mine.mjs --repo owner/name [options]

Options:
  --repo <owner/name>   Repository to mine (required)
  --since <YYYY-MM-DD>  Stop once PRs get older than this date (default: 12 months ago)
  --max-prs <n>         Stop after this many pull requests (default: 5000)
  --page-size <n>       Pull requests per GraphQL page, 1-50 (default: 20)
  --data-dir <path>     Corpus root (default: data)
  --resume              Continue from the saved cursor instead of starting over
  --state <s>           PR state filter: all | merged | open | closed (default: all)

Examples:
  node scripts/mine.mjs --repo vercel/next.js --since 2026-01-01
  node scripts/mine.mjs --repo my-org/my-app --resume`;

const options = {
  repo: { type: 'string' },
  since: { type: 'string' },
  'max-prs': { type: 'string' },
  'page-size': { type: 'string' },
  'data-dir': { type: 'string', default: 'data' },
  resume: { type: 'boolean', default: false },
  state: { type: 'string', default: 'all' },
};

const QUERY = `query($owner:String!,$name:String!,$size:Int!,$cursor:String){
  repository(owner:$owner,name:$name){
    pullRequests(first:$size, orderBy:{field:CREATED_AT,direction:DESC}, after:$cursor){
      pageInfo{ hasNextPage endCursor }
      nodes{
        number title url state createdAt mergedAt closedAt additions deletions changedFiles
        author{ login __typename }
        labels(first:10){ nodes{ name } }
        reviews(first:50){ totalCount nodes{ state submittedAt url body author{ login __typename } } }
        comments(first:30){ totalCount nodes{ createdAt url body author{ login __typename } } }
        reviewThreads(first:60){ totalCount nodes{
          isResolved isOutdated path line originalLine
          comments(first:12){ totalCount nodes{ createdAt url body author{ login __typename } } }
        } }
      }
    }
  }
}`;

function monthsAgo(count) {
  const date = new Date();
  date.setMonth(date.getMonth() - count);
  return date.toISOString().slice(0, 10);
}

function positiveInt(value, fallback, { max = Infinity } = {}) {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

const values = parseCliArgs({ options, usage: USAGE });
const { owner, name } = splitRepo(values.repo);
const since = values.since ?? monthsAgo(12);
if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) {
  process.stderr.write('--since must be YYYY-MM-DD\n');
  process.exit(2);
}
const sinceTime = Date.parse(`${since}T00:00:00Z`);
const maxPrs = positiveInt(values['max-prs'], 5000);
const pageSize = positiveInt(values['page-size'], 20, { max: 50 });
const stateFilter = values.state.toLowerCase();
if (!['all', 'merged', 'open', 'closed'].includes(stateFilter)) {
  process.stderr.write('--state must be one of: all, merged, open, closed\n');
  process.exit(2);
}

const paths = corpusPaths({ dataDir: values['data-dir'], owner, name });

const previous = values.resume && existsSync(paths.state) ? JSON.parse(readFileSync(paths.state, 'utf8')) : null;
if (previous?.done) {
  process.stdout.write(`Corpus already complete (${formatInteger(previous.prs)} PRs). Drop --resume to remine.\n`);
  process.exit(0);
}
if (!previous) {
  for (const file of [paths.prs, paths.reviews, paths.comments]) writeFileSync(file, '');
}

const totals = {
  prs: previous?.prs ?? 0,
  reviews: previous?.reviews ?? 0,
  humanInline: previous?.humanInline ?? 0,
  humanConversation: previous?.humanConversation ?? 0,
  botComments: previous?.botComments ?? 0,
  changesRequested: previous?.changesRequested ?? 0,
  truncated: previous?.truncated ?? 0,
};

function writeRecords(file, records) {
  if (records.length === 0) return;
  appendFileSync(file, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
}

function keepPr(pr) {
  if (stateFilter === 'all') return true;
  if (stateFilter === 'merged') return Boolean(pr.mergedAt);
  return pr.state.toLowerCase() === stateFilter;
}

await assertGhReady();
process.stdout.write(`Mining ${owner}/${name} — PRs created since ${since}, cap ${formatInteger(maxPrs)}\n`);

let cursor = previous?.cursor ?? null;
let reachedSince = false;
let hasNextPage = true;

while (hasNextPage && totals.prs < maxPrs && !reachedSince) {
  const data = await graphql({ query: QUERY, variables: { owner, name, size: pageSize, cursor } });
  const page = data?.repository?.pullRequests;
  if (!page) throw new Error(`Repository ${owner}/${name} not found or not accessible.`);

  const prRecords = [];
  const reviewRecords = [];
  const commentRecords = [];

  for (const pr of page.nodes) {
    if (Date.parse(pr.createdAt) < sinceTime) {
      reachedSince = true;
      break;
    }
    if (!keepPr(pr)) continue;

    const prAuthor = actorOf(pr);
    const truncatedParts = [];
    if (pr.reviews.totalCount > pr.reviews.nodes.length) truncatedParts.push('reviews');
    if (pr.comments.totalCount > pr.comments.nodes.length) truncatedParts.push('conversation');
    if (pr.reviewThreads.totalCount > pr.reviewThreads.nodes.length) truncatedParts.push('threads');
    if (truncatedParts.length > 0) totals.truncated += 1;

    let prChangesRequested = 0;
    for (const review of pr.reviews.nodes) {
      const reviewer = actorOf(review);
      const bot = isBot(reviewer);
      if (review.state === 'CHANGES_REQUESTED' && !bot) prChangesRequested += 1;
      reviewRecords.push({
        pr: pr.number,
        prAuthor: prAuthor.login,
        author: reviewer.login,
        isBot: bot,
        state: review.state,
        submittedAt: review.submittedAt,
        url: review.url,
        body: review.body ?? '',
      });
    }
    totals.reviews += pr.reviews.nodes.length;
    totals.changesRequested += prChangesRequested > 0 ? 1 : 0;

    for (const thread of pr.reviewThreads.nodes) {
      thread.comments.nodes.forEach((comment, index) => {
        const author = actorOf(comment);
        const bot = isBot(author);
        if (bot) totals.botComments += 1;
        else if (author.login !== prAuthor.login) totals.humanInline += 1;
        commentRecords.push({
          kind: 'inline',
          pr: pr.number,
          prAuthor: prAuthor.login,
          author: author.login,
          isBot: bot,
          isSelf: author.login === prAuthor.login,
          isReply: index > 0,
          path: thread.path ?? null,
          line: thread.line ?? thread.originalLine ?? null,
          threadResolved: thread.isResolved,
          threadOutdated: thread.isOutdated,
          createdAt: comment.createdAt,
          url: comment.url,
          body: comment.body ?? '',
        });
      });
    }

    for (const comment of pr.comments.nodes) {
      const author = actorOf(comment);
      const bot = isBot(author);
      if (bot) totals.botComments += 1;
      else if (author.login !== prAuthor.login) totals.humanConversation += 1;
      commentRecords.push({
        kind: 'conversation',
        pr: pr.number,
        prAuthor: prAuthor.login,
        author: author.login,
        isBot: bot,
        isSelf: author.login === prAuthor.login,
        isReply: false,
        path: null,
        line: null,
        threadResolved: null,
        threadOutdated: null,
        createdAt: comment.createdAt,
        url: comment.url,
        body: comment.body ?? '',
      });
    }

    prRecords.push({
      number: pr.number,
      title: pr.title,
      url: pr.url,
      state: pr.state,
      author: prAuthor.login,
      authorIsBot: isBot(prAuthor),
      createdAt: pr.createdAt,
      mergedAt: pr.mergedAt,
      closedAt: pr.closedAt,
      additions: pr.additions,
      deletions: pr.deletions,
      changedFiles: pr.changedFiles,
      labels: pr.labels.nodes.map((label) => label.name),
      reviewCount: pr.reviews.nodes.length,
      changesRequestedCount: prChangesRequested,
      truncated: truncatedParts,
    });
    totals.prs += 1;
    if (totals.prs >= maxPrs) break;
  }

  writeRecords(paths.prs, prRecords);
  writeRecords(paths.reviews, reviewRecords);
  writeRecords(paths.comments, commentRecords);

  hasNextPage = page.pageInfo.hasNextPage;
  cursor = page.pageInfo.endCursor;
  writeFileSync(
    paths.state,
    `${JSON.stringify(
      {
        repo: `${owner}/${name}`,
        since,
        stateFilter,
        cursor,
        done: !hasNextPage || reachedSince || totals.prs >= maxPrs,
        minedAt: new Date().toISOString(),
        ...totals,
      },
      null,
      2,
    )}\n`,
  );

  process.stderr.write(
    `  ${formatInteger(totals.prs)} PRs · ${formatInteger(totals.humanInline)} human inline comments · ` +
      `${formatInteger(totals.changesRequested)} PRs with changes requested\n`,
  );
}

const stop = reachedSince ? `PRs older than ${since}` : totals.prs >= maxPrs ? `--max-prs cap` : 'end of history';
process.stdout.write(
  [
    `\nCorpus written to ${paths.root}`,
    `  pull requests            ${formatInteger(totals.prs)}`,
    `  reviews                  ${formatInteger(totals.reviews)}`,
    `  human inline comments    ${formatInteger(totals.humanInline)}`,
    `  human PR-thread comments ${formatInteger(totals.humanConversation)}`,
    `  bot comments             ${formatInteger(totals.botComments)}`,
    `  PRs with changes requested ${formatInteger(totals.changesRequested)}`,
    totals.truncated > 0 ? `  PRs with truncated pages ${formatInteger(totals.truncated)} (raise --page-size limits if this is large)` : null,
    `  stopped at: ${stop}`,
    `\nNext: node scripts/analyze.mjs --repo ${owner}/${name}`,
  ]
    .filter(Boolean)
    .join('\n') + '\n',
);
