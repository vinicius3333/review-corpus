---
name: review-corpus
description: Build a repository's own review checklist from its pull-request history — mine real reviewer comments, cluster them with a coding-agent CLI, and write a skill where every rule cites the comment it came from. Use when the user wants to review a change the way their team actually reviews it, wants to know what reviewers on a repo keep asking for, wants to pre-empt review comments before opening a PR, or asks to build or refresh a review skill from PR feedback.
---

# Review corpus

A team's real standards live in its review comments, not in its style guide. The style guide says what
someone once decided; the comments say what reviewers keep re-typing — which is itself evidence the
guide isn't landing.

This skill turns that history into a **corpus**, then into a checklist where every rule carries a
**citation**: a verbatim quote, its author, and its PR. A rule you cannot quote does not ship. That
single constraint is what separates this from asking a model to guess at a team's preferences.

Scripts live in this project (`scripts/`). Run them from its root.

## 1. Scope the corpus

```bash
node scripts/mine.mjs --repo <owner>/<name> --since <YYYY-MM-DD>
```

Default window is 12 months. Widen it for a quiet repo, narrow it when the team's conventions changed
recently — a corpus older than the current architecture teaches rules nobody enforces any more.

**Done when** the run prints its totals and `raw/state.json` has `"done": true`. Check
`substantive human comments` in the output: under ~100 and the rules that follow will be thin, so
widen `--since` or drop `--state merged` before continuing. Say so out loud if you proceed anyway.

## 2. Rank it

```bash
node scripts/analyze.mjs --repo <owner>/<name>
```

This is the cheap deterministic pass: who reviews, which themes carry weight, which comments carry a
rule at all. It writes `report/summary.md` and the batches the model will read.

**Done when** you have read `summary.md` end to end and can name: the top five themes by weight, the
two or three reviewers who leave most of the feedback, the comments the team repeats verbatim, and the
symbols they name most. Those four lists are the spine of the skill you are about to write.

## 3. Extract the rules

```bash
node scripts/synthesize.mjs --repo <owner>/<name> --provider claude
```

Two model passes: extract rules per batch, then cluster duplicates across batches. Default `chunks`
mode lets the model name the themes — the keyword taxonomy in `config/themes.json` is only a hint, and
a repo whose review culture it does not fit should still come out right. Budget a few minutes per
batch; `--concurrency` and `--provider codex` both shift that.

**Done when** `report/rules.md` exists and you have read it. Fewer than ~15 rules means the corpus was
too small (back to step 1) or the batches were mostly noise (check `dropped` in `report/rules.json`).

## 4. Gate on citations

```bash
node scripts/verify.mjs --repo <owner>/<name> --annotate
```

Every quote is checked against the raw corpus. A `quote-mismatch` is a model stitching two comments
together or smoothing someone's words — it is exactly the failure this gate exists for.

**Done when** verification passes `--min-ratio`, or every flagged rule is resolved: re-extract its
batch with `--force --only <batch>`, or delete the rule. Never carry an unverified quote into the
skill. Report the final ratio to the user.

## 5. Write the skill

Follow [`references/authoring.md`](references/authoring.md) — section shape, ranking, what to leave
out, and how to split reviewer profiles and named symbols into their own files. Start from
[`templates/review-skill.md`](templates/review-skill.md).

**Done when** every rule in the new skill traces to a verified citation in `rules.json`, sections are
ordered by corpus weight rather than by your sense of importance, and nothing appears that the repo's
own contributor docs already say plainly.

## 6. Prove it on a real diff

Install the skill, then run it against a recent merged PR that drew review comments — one the corpus
already contains.

**Done when** the skill raises at least one finding that matches a category a human actually raised on
that PR, and you can state which of its rules fired. A checklist that stays silent on a PR the team
sent back is not finished.

## Refreshing

Rerun on a schedule. `mine.mjs --resume` continues from the saved cursor; `analyze.mjs` is cheap;
`synthesize.mjs` caches per batch, so only new batches cost a model call. New rules that survive step
4 get appended to the skill and the ranking recomputed — a team's conventions drift, and a checklist
frozen at mining time slowly stops matching the team.

Script flags, provider notes, and failure diagnosis: [`references/pipeline.md`](references/pipeline.md).
