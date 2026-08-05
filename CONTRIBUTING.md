# Contributing

Thanks for helping. This project keeps one promise: **a mined rule always cites a real comment.** Your
change gets judged first on whether it holds that line.

## Setup

```bash
git clone https://github.com/vinicius3333/review-corpus.git
cd review-corpus
gh auth status          # read access to whatever repo you mine
node --version          # 22 or newer
```

No `npm install`. The scripts carry **zero dependencies**, by design: Node, `gh`, and one agent CLI are
the whole toolchain. A pull request that adds a runtime dependency needs to argue for it in the
description.

## Tests

```bash
npm test        # node --test, no network, no model calls
```

Unit tests cover the pure parts: comment scoring, acknowledgement detection, quote matching, theme
loading, JSON extraction, the concurrency helper. `test/pipeline.test.mjs` runs `analyze.mjs` and
`verify.mjs` over the synthetic corpus in `fixtures/` and asserts the citation gate rejects
`fixtures/rules.poisoned.json`, which holds a smoothed quote, a citation to a PR that does not exist, and
a rule with no evidence.

That last test is the one to keep alive. Loosen the matcher too far and it goes red, which is the whole
point of having it.

## Run the pipeline before changing it

```bash
node scripts/mine.mjs       --repo sindresorhus/ky --since 2025-01-01 --max-prs 25
node scripts/analyze.mjs    --repo sindresorhus/ky
node scripts/synthesize.mjs --repo sindresorhus/ky --provider claude
node scripts/verify.mjs     --repo sindresorhus/ky --annotate
```

A small public repo gives you a fast loop. `--dry-run` on `synthesize.mjs` writes the prompts without
spending a model call.

## Layout

| Path | What lives there |
| --- | --- |
| `scripts/*.mjs` | one stage each: mine, analyze, synthesize, verify |
| `scripts/lib/` | `gh` wrapper, CLI parsing, text scoring, theme matching, provider adapters |
| `config/themes.json` | keyword taxonomy, a hint for the model and never the source of truth |
| `skill/` | the agent skill that runs the pipeline and authors the output skill |
| `fixtures/` | synthetic corpus and rule files the tests run against |
| `test/` | `node:test` suites, unit plus one end-to-end over the fixtures |
| `data/` | mined corpora. Never committed. See below. |

## Never commit a corpus

`data/` is gitignored and stays that way. It holds real people's review comments pulled from their
repositories. Keep it local. To show a problem in an issue, quote the few lines that demonstrate it.

## What good changes look like

**Scoring and prompts** (`scripts/lib/text.mjs`, the prompts in `synthesize.mjs`) decide output quality.
When you touch them, put before and after numbers in the pull request:

```
node scripts/verify.mjs --repo <repo>   # quotes checked / verified / rules fully backed
```

A change that raises rule count while lowering the verified ratio is a regression.

**Provider adapters** go in `scripts/lib/provider.mjs`. An adapter takes a prompt on stdin and returns
the model's final text, nothing more. It must not need an API key of its own; it drives a CLI the
contributor has already authenticated.

**The taxonomy** (`config/themes.json`) welcomes new themes and patterns. Keep the patterns
stack-agnostic where you can. Remember that the default mode ignores the taxonomy, so a new theme helps
`--mode themes` and the hint vocabulary.

**The skill** (`skill/`) is prose the agent executes. Keep the steps ordered, keep each completion
criterion checkable, and push reference material into `skill/references/` instead of growing `SKILL.md`.

## Style

- JavaScript, ESM, Node built-ins only. No transpiler, no bundler, no framework.
- Plain language in every document: lead with the point, short sentences, active voice, no filler.
- Self-documenting code over comments. Comment the why when a choice looks arbitrary.
- Commits follow Conventional Commits: `feat(mine): follow review thread pagination`. Imperative mood, 50
  characters or fewer in the subject, no ticket prefix.

## Pull requests

- One concern per pull request.
- Say what you ran. `npm test` always, plus a real pipeline run on a public repo when you change mining,
  scoring, prompts, or verification.
- Include the verification numbers whenever output quality could move.
- No AI attribution lines in commits or descriptions.

## Reporting bad output

A hallucinated citation, a rule nobody wrote, a theme that swallows everything: those are the most
valuable bugs this project can receive. Use the **Mined rule quality** issue template and include the
repo, the window, the provider and model, and the offending rule with its claimed citation.
