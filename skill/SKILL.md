---
name: review-corpus
description: Build a repository's review checklist from its pull-request history: mine real reviewer comments, cluster them with a coding-agent CLI, and write a skill where every rule cites the comment it came from. Use when the user wants to review a change the way their team reviews it, wants to know what reviewers on a repo keep asking for, wants to pre-empt review comments before opening a PR, or asks to build or refresh a review skill from PR feedback.
---

# Review corpus

A team's standards live in its review comments. The style guide records what someone decided once; the
comments show what reviewers keep re-typing, PR after PR.

This skill turns that history into a **corpus**, then into a checklist where every rule carries a
**citation**: a verbatim quote, its author, and its PR. Drop any rule you cannot quote. Skip that gate
and you ship a model's guess at your team's preferences.

Scripts live in this project (`scripts/`). Run them from its root.

## 1. Scope the corpus

```bash
node scripts/mine.mjs --repo <owner>/<name> --since <YYYY-MM-DD>
```

The default window covers 12 months. Widen it for a quiet repo. Narrow it when the team changed its
conventions recently, since a corpus older than the current architecture teaches rules nobody enforces.

**Done when** the run prints its totals and `raw/state.json` says `"done": true`. Read the
`substantive human comments` line: under roughly 100, the rules that follow will be thin, so widen
`--since` or switch to `--state merged` before continuing. Tell the user if you proceed anyway.

## 2. Rank it

```bash
node scripts/analyze.mjs --repo <owner>/<name>
```

This is the cheap deterministic pass: who reviews, which themes carry weight, which comments carry a
rule at all. It writes `report/summary.md` and the batches the model will read.

**Done when** you have read `summary.md` end to end and can name the top five themes by weight, the two
or three reviewers who leave most of the feedback, the comments the team repeats verbatim, and the
symbols they name most. Those four lists form the spine of the skill you are about to write.

## 3. Extract the rules

```bash
node scripts/synthesize.mjs --repo <owner>/<name> --provider claude
```

Two model passes run here: extract rules per batch, then cluster duplicates across batches. Default
`chunks` mode lets the model name the themes, so a repo whose review culture the keyword taxonomy misses
still comes out right. Budget a few minutes per batch. `--concurrency` and `--provider codex` both shift
that.

**Done when** `report/rules.md` exists and you have read it. Fewer than about 15 rules means the corpus
was too small (back to step 1) or the batches held mostly noise (check `dropped` in
`report/rules.json`).

## 4. Gate on citations

```bash
node scripts/verify.mjs --repo <owner>/<name> --annotate
```

The script checks every quote against the raw corpus. A `quote-mismatch` means the model stitched two
comments together or smoothed someone's words, which is the failure this gate exists to catch.

**Done when** verification clears `--min-ratio`, or you resolved every flagged rule: re-extract its
batch with `--force --only <batch>`, or delete the rule. Never carry an unverified quote into the skill.
Report the final ratio to the user.

## 5. Write the skill

Follow [`references/authoring.md`](references/authoring.md) for section shape, ranking, what to leave
out, and how to split reviewer profiles and named symbols into their own files. Start from
[`templates/review-skill.md`](templates/review-skill.md).

**Done when** every rule in the new skill traces to a verified citation in `rules.json`, corpus weight
sets the section order rather than your sense of importance, and nothing in it repeats what the repo's
own contributor docs already say plainly.

## 6. Prove it on a real diff

Install the skill, then run it against a recent merged PR that drew review comments, one the corpus
already holds.

**Done when** the skill raises at least one finding matching a category a human raised on that PR, and
you can name which of its rules fired. A checklist that stays silent on a PR the team sent back is not
finished.

## Refreshing

Rerun on a schedule. `mine.mjs --resume` continues from the saved cursor, `analyze.mjs` costs nothing,
and `synthesize.mjs` caches per batch, so only new batches spend a model call. Append the new rules that
survive step 4 and recompute the ranking. Teams drift, and a checklist frozen at mining time slowly
stops matching them.

Script flags, provider notes, and failure diagnosis: [`references/pipeline.md`](references/pipeline.md).
