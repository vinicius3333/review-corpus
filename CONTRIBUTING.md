# Contributing

Thanks for helping. This project has one promise to keep: **a mined rule always cites a real comment.**
Changes are judged first on whether they hold that line.

## Setup

```bash
git clone https://github.com/vinicius3333/review-corpus.git
cd review-corpus
gh auth status          # read access to whatever repo you mine
node --version          # 22 or newer
```

No `npm install`. The scripts have **zero dependencies** and that is a design constraint, not an
accident — the only requirements are Node, `gh`, and one agent CLI. A pull request that adds a runtime
dependency needs to argue for it in the description.

## Run the pipeline once before changing it

```bash
node scripts/mine.mjs       --repo sindresorhus/ky --since 2025-01-01 --max-prs 25
node scripts/analyze.mjs    --repo sindresorhus/ky
node scripts/synthesize.mjs --repo sindresorhus/ky --provider claude
node scripts/verify.mjs     --repo sindresorhus/ky --annotate
```

A small public repo makes a fast loop. `--dry-run` on `synthesize.mjs` writes the prompts without
spending a model call.

## Layout

| Path | What lives there |
| --- | --- |
| `scripts/*.mjs` | one stage each: mine → analyze → synthesize → verify |
| `scripts/lib/` | `gh` wrapper, CLI parsing, text scoring, theme matching, provider adapters |
| `config/themes.json` | keyword taxonomy — a hint for the model, never the source of truth |
| `skill/` | the agent skill that drives the pipeline and authors the output skill |
| `data/` | mined corpora. Never committed. See below. |

## Never commit a corpus

`data/` is gitignored and must stay that way. It holds real people's review comments pulled from their
repositories. Keep it local, and when you need to show a problem in an issue, quote the few lines that
demonstrate it rather than attaching a dump.

## What good changes look like

**Scoring and prompts** (`scripts/lib/text.mjs`, the prompts in `synthesize.mjs`) are the parts that
decide output quality. When you touch them, put before/after numbers in the pull request:

```
node scripts/verify.mjs --repo <repo>   # quotes checked / verified / rules fully backed
```

A change that raises rule count while lowering the verified ratio is a regression.

**Provider adapters** go in `scripts/lib/provider.mjs`. An adapter takes a prompt on stdin and returns
the model's final text — nothing else. Adapters must not need an API key of their own; they drive a CLI
the contributor already has authenticated.

**The taxonomy** (`config/themes.json`) welcomes new themes and patterns. Keep patterns
stack-agnostic where you can, and remember the default mode ignores the taxonomy entirely — a new theme
helps `--mode themes` and the hint vocabulary, not the main path.

**The skill** (`skill/`) is prose the agent executes. Keep steps ordered, keep each step's completion
criterion checkable, and push reference material into `skill/references/` rather than growing
`SKILL.md`.

## Style

- JavaScript, ESM, Node built-ins only. No transpiler, no bundler, no framework.
- Plain language in every document: lead with the point, short sentences, active voice, no filler.
- Self-documenting code over comments. Comment the *why* when a choice looks arbitrary.
- Commits use Conventional Commits: `feat(mine): follow review thread pagination`. Imperative mood,
  50 characters or fewer in the subject, no ticket prefix.

## Pull requests

- One concern per pull request.
- Say what you ran. `node --check` on every touched script, plus a real pipeline run on a public repo
  when you change mining, scoring, prompts, or verification.
- Include the verification numbers when output quality could move.
- No AI attribution lines in commits or descriptions.

## Reporting bad output

A hallucinated citation, a rule nobody wrote, a theme that swallows everything — those are the most
valuable bugs this project can receive. Use the **Mined rule quality** issue template and include the
repo, the window, the provider and model, and the offending rule with its claimed citation.
