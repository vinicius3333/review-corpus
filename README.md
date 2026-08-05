# review-corpus

Build a repository's code-review checklist from the reviews it already has.

Your team's standards live in its pull-request comments. This project mines them, clusters them with a
coding-agent CLI, and writes rules that each cite the comment behind them: verbatim quote, author, PR
number. Then it checks every quote against the raw corpus. A rule nobody wrote cannot survive that pass.

Install the result as an agent skill. Run it on your branch before you open a PR and it tells you what
your reviewers would have sent back.

## Install

```bash
git clone https://github.com/vinicius3333/review-corpus.git
cd review-corpus
```

## Requirements

- Node 22+
- [`gh`](https://cli.github.com) authenticated (`gh auth status`)
- one agent CLI for the synthesis step: `claude`, `codex`, or your own through `REVIEW_PROVIDER_CMD`

You need read access to the repo you mine. The scripts write nothing to GitHub.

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
| `raw/*.jsonl` | every PR, review, and comment, with bots flagged |
| `report/summary.md` | reviewer table, ranked themes, repeated comments, named symbols, hot files |
| `report/batches/` | the comments the model reads, as chunks and as taxonomy shards |
| `report/rules.md` | the mined rules, grouped by theme, each with its citations |
| `report/rules.json` | the same rules as data, with verification flags |

`--help` lists the flags on any script. `skill/references/pipeline.md` covers them all, plus how to
diagnose a bad run.

## How it works

1. **Mine.** One GraphQL call per page pulls PRs with their reviews, review threads, and PR-thread
   comments. The script flags bot accounts and keeps them out of the human totals.
2. **Rank.** A deterministic pass scores every comment for whether it carries a rule at all, looking for
   prescriptive phrasing, named symbols, and suggestion blocks. Acknowledgements go. The survivors then
   round-robin across authors, so one prolific reviewer cannot fill a batch alone.
3. **Extract.** A model reads each batch and returns rules with verbatim evidence, naming the themes as
   it goes. The keyword taxonomy in `config/themes.json` supplies hints.
4. **Cluster.** A second pass merges duplicate rules across batches by moving **ids only**, so it cannot
   corrupt a quote. Whatever it forgets survives as its own rule.
5. **Verify.** The last script matches every quote against the corpus by comment url, then by PR and
   author. It prints the mismatches and exits non-zero below `--min-ratio`.

## The skill

`skill/` runs the pipeline and then writes the repo-specific review skill. `SKILL.md` holds the process,
`references/authoring.md` turns rules into a checklist worth running, `references/pipeline.md` documents
the scripts, and `templates/review-skill.md` fixes the output shape.

Link it where your agent looks for skills:

```bash
ln -s "$PWD/skill" ~/.claude/skills/review-corpus
```

## The people in your corpus

Keep the logins while the checklist stays inside your team. The citation is what makes a rule checkable.
Publishing it anywhere else, swap the logins for role labels and write about how someone reviews rather
than what they are like.

## Contributing

Bug reports about bad output help most. A rule that traces to no real comment breaks the promise the
project is built on. Start with [CONTRIBUTING.md](CONTRIBUTING.md); the
[code of conduct](CODE_OF_CONDUCT.md) and [security policy](SECURITY.md) sit beside it.

## License

MIT
