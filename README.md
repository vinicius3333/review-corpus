# review-corpus

Build a repository's code-review checklist from the reviews it already has.

A team's real standards live in its pull-request comments, not in its style guide. This project mines
those comments, clusters them with a coding-agent CLI (`claude`, `codex`, or any command you point it
at), and produces rules where **every rule cites the comment it came from** — verbatim quote, author,
PR number. Quotes are then checked back against the raw corpus, so a rule nobody actually wrote cannot
survive.

The output is meant to become an agent skill: run it on your branch before you open a PR and find what
your team would have sent back.

## Install

```bash
git clone https://github.com/vinicius3333/review-corpus.git
cd review-corpus
```

## Requirements

- Node 22+
- [`gh`](https://cli.github.com) authenticated (`gh auth status`)
- One agent CLI for the synthesis step: `claude`, `codex`, or your own via `REVIEW_PROVIDER_CMD`

Read access to the repository is all that is needed. Nothing is written to GitHub.

## Use

```bash
node scripts/mine.mjs      --repo owner/name --since 2025-08-01
node scripts/analyze.mjs   --repo owner/name
node scripts/synthesize.mjs --repo owner/name --provider claude
node scripts/verify.mjs    --repo owner/name --annotate
```

Everything lands in `data/owner__name/`:

| Path | What it holds |
| --- | --- |
| `raw/*.jsonl` | every PR, review, and comment, bots flagged |
| `report/summary.md` | reviewer table, ranked themes, repeated comments, named symbols, hot files |
| `report/batches/` | the comments the model reads, as chunks and as taxonomy shards |
| `report/rules.md` | the mined rules, grouped by theme, each with its citations |
| `report/rules.json` | the same rules as data, with verification flags |

`--help` on any script lists its flags. `skill/references/pipeline.md` explains all of them and how to
diagnose a bad run.

## How it works

1. **Mine** — one GraphQL call per page pulls PRs with their reviews, review threads, and PR-thread
   comments. Bot accounts are detected and kept separate from human feedback.
2. **Rank** — a deterministic pass scores each comment for whether it carries a rule at all
   (prescriptive phrasing, named symbols, suggestion blocks), drops acknowledgements, and spreads the
   survivors across authors so one prolific reviewer cannot dominate.
3. **Extract** — a model reads each batch and returns rules with verbatim evidence. By default it names
   the themes itself; the keyword taxonomy in `config/themes.json` is only a hint.
4. **Cluster** — a second model pass merges duplicate rules across batches by moving **ids only**, so
   it can never corrupt a quote. Anything it forgets survives as its own rule.
5. **Verify** — every quote is matched against the raw corpus by comment url, then by PR and author.
   Mismatches are reported and the run exits non-zero below `--min-ratio`.

## The skill

`skill/` is an agent skill that drives the whole pipeline and then writes the repo-specific review
skill: `SKILL.md` for the process, `references/authoring.md` for how rules become a checklist worth
running, `references/pipeline.md` for the scripts, `templates/review-skill.md` for the output shape.

Install it by linking it where your agent looks for skills, for example:

```bash
ln -s "$PWD/skill" ~/.claude/skills/review-corpus
```

## Notes on people

Review comments are written by named people. Two things follow. Keep attribution when the result stays
inside the team — a citation is what makes a rule checkable. Replace logins with role labels before
publishing a mined checklist anywhere else, and describe reviewing patterns rather than character.

## Contributing

Bug reports about bad output are the most useful kind here — a rule that cannot be traced to a real
comment breaks the project's core promise. Start with [CONTRIBUTING.md](CONTRIBUTING.md); see also the
[code of conduct](CODE_OF_CONDUCT.md) and [security policy](SECURITY.md).

## License

MIT
