# Pipeline reference

Four scripts, one direction. Each writes under `data/<owner>__<name>/`.

```
mine.mjs       GitHub  →  raw/{prs,reviews,comments}.jsonl
analyze.mjs    raw     →  report/summary.{md,json} + report/batches/{chunks,themes}/
synthesize.mjs batches →  report/rules/{mode}/*.json → report/rules.{md,json}
verify.mjs     rules   →  pass/fail per quote against raw/
```

## mine.mjs

| Flag | Meaning |
| --- | --- |
| `--repo owner/name` | required |
| `--since YYYY-MM-DD` | stop once PRs get older than this (default: 12 months ago) |
| `--max-prs n` | hard cap (default 5000) |
| `--page-size n` | PRs per GraphQL page, 1–50 (default 20) |
| `--state all\|merged\|open\|closed` | `merged` gives the cleanest signal: feedback someone acted on |
| `--resume` | continue from the saved cursor |
| `--data-dir path` | corpus root (default `data`) |

One GraphQL call per page pulls reviews, review threads, and PR-thread comments together. The script
detects bots by login shape and account type, counts them, and keeps them out of the human totals.

`PRs with truncated pages` in the output means a PR carried more reviews or threads than one page holds.
A handful is noise. Many of them, and you are mining a repo with enormous threads: lower `--page-size`
and raise the inner page sizes in the query.

## analyze.mjs

| Flag | Meaning |
| --- | --- |
| `--themes path` | taxonomy JSON (default `config/themes.json`) |
| `--per-theme n` | candidates kept per theme batch (default 60) |
| `--chunk n` | candidates per chunk batch (default 40) |
| `--min-score n` | minimum quote score to keep a comment (default 3) |
| `--exclude logins` | drop specific logins on top of bot detection |

The script scores each comment for whether it carries a rule at all: prescriptive phrasing, imperative
openings, questions, named symbols, suggestion blocks, sane length. It counts acknowledgements ("done",
"lgtm", emoji) and drops them. Selection then round-robins across authors, so one prolific reviewer
cannot crowd out the rest of the team.

Two batch families come out, both carrying the same stable comment ids:

- `batches/chunks/`: every candidate, taxonomy-free. The model names the themes. **Default.**
- `batches/themes/`: pre-sharded by the keyword taxonomy. Useful once you have tuned
  `config/themes.json` for the stack and want one focused pass per theme.

A large `Unclassified` bucket points at a taxonomy gap, not a corpus problem. In `chunks` mode it costs
nothing, because the model handles classification.

## synthesize.mjs

| Flag | Meaning |
| --- | --- |
| `--provider claude\|codex\|command` | default `claude` |
| `--model name` | provider model override (`claude` defaults to `sonnet`) |
| `--mode chunks\|themes` | which batch family to read |
| `--concurrency n` | parallel provider calls (default 3) |
| `--only ids` | re-run specific batches (`chunk-003,chunk-007`) |
| `--force` | ignore cached per-batch results |
| `--no-merge` | skip clustering |
| `--dry-run` | write prompts to `report/prompts/` and stop |

Pass 1 extracts rules per batch, in parallel, and caches each result, so retrying a failed batch is
cheap. Pass 2 clusters rules across batches by moving **ids only**: the merge model never retypes a
quote, so it cannot corrupt one. Any rule the merge forgets survives as its own group, and nothing drops
silently.

`--provider command` runs `REVIEW_PROVIDER_CMD` as a shell command with the prompt on stdin and the
answer on stdout, which covers any other CLI.

Rough cost signal: a 40-comment batch takes 2 to 4 minutes on a mid-tier model. The prompts are large
but they are inputs only. Use `--dry-run` to read one before spending on a full run.

## verify.mjs

| Flag | Meaning |
| --- | --- |
| `--annotate` | write `verified` flags back into `rules.json` |
| `--min-ratio 0-1` | exit non-zero below this share (default 0.95) |

Matching runs by comment url first, then by PR and author. Quotes may elide with an ellipsis, in which
case each fragment must appear, in order. Statuses:

- `verified`: the quote sits in that comment.
- `quote-mismatch`: the comment exists, the words do not. Usually two comments blended, or someone's
  wording smoothed. Drop the rule or re-extract its batch.
- `no-such-comment`: the citation points at nothing. Always drop.
- `no-evidence`: a rule with an empty evidence array. Always drop.

## When something breaks

- **`gh` errors and rate limits.** `graphql()` retries with backoff on rate-limit and 5xx responses. Run
  `gh auth status` first; mining a private repo needs a token with `repo` scope.
- **Empty corpus.** Check the repo has reviews in the window at all. Some teams review in Slack, which
  leaves no corpus to mine. Say that plainly instead of manufacturing rules.
- **"Provider did not return parseable JSON".** That batch caches as failed. Retry it with
  `--force --only <batch>`, or reach for a stronger model.
- **Everything lands in one theme.** One concern dominates the corpus, common in infra repos, or the
  window is too narrow to show variety.
