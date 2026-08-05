# Authoring the review skill

`rules.md` is raw material, not the deliverable. This is how it becomes a skill an agent runs well.

## What the skill is for

One job: before a change goes up for review, find what this team would send back. Everything that does
not serve that job is weight.

## Rank by corpus weight, not by taste

Order sections by how much review effort the theme absorbs — `report/rules.json` already gives you
`themeOrder`, and `summary.json` gives mention counts per theme. Put the heaviest first and say so in
the heading, because the ordering is a claim the reader can check:

```markdown
## 1. Tenant scoping and permissions — 107 comments, the #1 blocker
```

Label counts as approximate. They come from keyword matching and clustering, not from a census.

Inside a section, blocking rules first, then should-fix, then nits. Do not mix a formatting nit into a
section about data loss; the agent will treat them as equals.

## One rule, one citation

Every bullet is: the rule in the imperative, then the evidence.

```markdown
- **Scope every query by `systemId`, in the first `$match`.** *"have you tried with super admins or
  network admins? `getUserSystemId` won't work for them"* (mateusragazzi, PR16203); also PR16784,
  PR17185.
```

Rules for the citation:

- Quote verbatim, from the verified evidence only. If you cannot find the words in `rules.json`, the
  rule does not go in.
- Name the author and the PR. That is what makes a rule checkable instead of an assertion, and it is
  what lets a skeptical reader audit you in one click.
- Where three PRs say the same thing, quote the sharpest one and list the rest by number.
- Keep the team's own vocabulary, including their spelling of domain nouns.

## What to leave out

- **Anything the repo's contributor docs already state plainly.** Read `CONTRIBUTING.md`, `AGENTS.md`,
  `CLAUDE.md`, and any coding-standards doc first. Skip what they cover well; the corpus earns its
  place by holding what reviewers re-type *anyway*. When the corpus contradicts a doc, say so
  explicitly — that gap is one of the most useful things you will find.
- **One-off nits about a unique call site.** They do not generalize.
- **Rules with a single low-confidence citation** unless the consequence is severe (security, data
  loss). Mark the ones you keep as thin evidence.
- **Bot comments.** `summary.json` keeps a sample under `botFindingSample`. If a bot's genuine catches
  recur, give them one short "triage, don't trust" section listing what it reliably finds.

## Files to split out

Keep `SKILL.md` walkable — roughly 350 lines. Push these behind pointers:

- `references/reviewer-profiles.md` — one section per reviewer: what they block on, their recurring
  one-word comments, and a closing "pre-empt them by …" line. Build it from `summary.json`
  (`reviewers[].topThemes`, comments-per-review, CHANGES_REQUESTED rate) plus the evidence authors in
  `rules.json`. Reviewers are people: describe reviewing patterns, not character, and use they/them
  unless the repo shows otherwise.
- `references/named-symbols.md` — the helpers, components, and config keys reviewers point at, from
  `summary.json` `namedSymbols` and each rule's `symbols`. This is the single most useful reference at
  run time: it turns "does this already exist?" into a lookup.
- `references/hot-paths.md` — optional. `summary.json` `hottestPaths` shows which files draw comments;
  useful when a repo has a few chronically contested areas.

## The process block

A checklist without a process gets skimmed. Open the generated skill with steps the agent runs:

1. Get the diff: `git diff <base>...HEAD` — three dots, base is the branch it will merge into.
2. Walk the sections in order; the top sections are where the blockers live.
3. Before concluding something does not exist yet, search (`rg`, `fd`) and check
   `references/named-symbols.md`. Reviewers name the exact helper; they will find it if you do not.
4. Report `file:line`, the rule, and the citation behind it. Separate blocking from should-fix from nit.
5. Flag what a diff cannot answer — product intent, regression scope, whether a flow still works — as
   questions for the human, not as findings.

## Description and invocation

The description does the invocation work, so spend it on triggers: the repo name, "review my PR",
"review like the team would", and the reviewer logins whose comments the user wants to pre-empt. Keep
identity claims in the body where they cost nothing per turn.

## Two audiences, one choice

If the skill will only ever be used inside the team, keep the logins — attribution is the point. If it
will be published, replace them with role labels (`the infra reviewer`, `the frontend reviewer`) and
drop the profile file. Ask the user which one this is before you write a single name.
