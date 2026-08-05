# review-corpus

Build a repository's code-review checklist from the reviews it already has.

Your team's standards live in its pull-request comments. This project mines those comments, clusters
them with a coding-agent CLI (`claude`, `codex`, or any command you point it at), and produces rules
where **every rule cites the comment it came from**: verbatim quote, author, PR number. It then checks
each quote back against the raw corpus, so a rule nobody wrote cannot survive.

Install the result as an agent skill and run it on your branch before you open a PR. It tells you what
your reviewers would have sent back.

## Install

```bash
git clone https://github.com/vinicius3333/review-corpus.git
cd review-corpus
```

## Requirements

- Node 22+
- [`gh`](https://cli.github.com) authenticated (`gh auth status`)
- One agent CLI for the synthesis step: `claude`, `codex`, or your own via `REVIEW_PROVIDER_CMD`

You need read access to the repository you mine. The scripts write nothing to GitHub.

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

`--help` on any script lists its flags. `skill/references/pipeline.md` covers all of them and how to
diagnose a bad run.

## How it works

1. **Mine.** One GraphQL call per page pulls PRs with their reviews, review threads, and PR-thread
   comments. The script flags bot accounts and keeps them out of the human totals.
2. **Rank.** A deterministic pass scores each comment for whether it carries a rule at all: prescriptive
   phrasing, named symbols, suggestion blocks, sane length. It drops acknowledgements, then spreads the
   survivors across authors so one prolific reviewer cannot fill a batch alone.
3. **Extract.** A model reads each batch and returns rules with verbatim evidence. It names the themes
   itself; the keyword taxonomy in `config/themes.json` supplies hints and nothing more.
4. **Cluster.** A second model pass merges duplicate rules across batches by moving **ids only**, so it
   cannot corrupt a quote. Whatever it forgets survives as its own rule.
5. **Verify.** The last script matches every quote against the raw corpus by comment url, then by PR and
   author. It prints the mismatches and exits non-zero below `--min-ratio`.

## The skill

`skill/` holds an agent skill that runs the whole pipeline and then writes the repo-specific review
skill: `SKILL.md` for the process, `references/authoring.md` for turning rules into a checklist worth
running, `references/pipeline.md` for the scripts, `templates/review-skill.md` for the output shape.

Link it where your agent looks for skills:

```bash
ln -s "$PWD/skill" ~/.claude/skills/review-corpus
```

## People wrote these comments

Keep the logins while the result stays inside your team, because the citation is what makes a rule
checkable. Replace them with role labels before you publish a mined checklist anywhere else, and
describe how someone reviews rather than what they are like.

## Contributing

Bug reports about bad output help most here. A rule that traces to no real comment breaks the promise
the project is built on. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and see the
[code of conduct](CODE_OF_CONDUCT.md) and [security policy](SECURITY.md).

## License

MIT
