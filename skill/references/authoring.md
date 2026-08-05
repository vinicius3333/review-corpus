# Authoring the review skill

`rules.md` is raw material. This is how it becomes a skill an agent runs well.

## What the skill is for

One job: before a change goes up for review, find what this team would send back. Anything that does not
serve that job is weight.

## Rank by corpus weight

Order sections by how much review effort each theme absorbs. `report/rules.json` gives you `themeOrder`
and `summary.json` gives mention counts per theme. Put the heaviest first and say so in the heading, so a
reader can check the claim:

```markdown
## 1. Tenant scoping and permissions (107 comments, the #1 blocker)
```

Label the counts as approximate. They come from keyword matching and clustering, not from a census.

Inside a section, put blocking rules first, then should-fix, then nits. Keep a formatting nit out of a
section about data loss; the agent will treat them as equals.

## One rule, one citation

Every bullet holds the rule in the imperative, then the evidence.

```markdown
- **Scope every query by `systemId`, in the first `$match`.** *"have you tried with super admins or
  network admins? `getUserSystemId` won't work for them"* (mateusragazzi, PR16203); also PR16784,
  PR17185.
```

Rules for the citation:

- Quote verbatim, from verified evidence only. If you cannot find the words in `rules.json`, leave the
  rule out.
- Name the author and the PR. That turns a rule into something a skeptical reader audits in one click.
- Where three PRs say the same thing, quote the sharpest one and list the rest by number.
- Keep the team's vocabulary, including how they spell domain nouns.

## What to leave out

- **Anything the repo's contributor docs already state plainly.** Read `CONTRIBUTING.md`, `AGENTS.md`,
  `CLAUDE.md`, and any coding-standards doc first, then skip what they cover well. The corpus earns its
  place by holding what reviewers re-type anyway. Where the corpus contradicts a doc, say so: that gap is
  one of the most useful findings you will produce.
- **One-off nits about a unique call site.** They generalize to nothing.
- **Rules resting on a single low-confidence citation**, unless the consequence is severe (security, data
  loss). Mark the ones you keep as thin evidence.
- **Bot comments.** `summary.json` keeps a sample under `botFindingSample`. When a bot's genuine catches
  recur, give them one short "triage, don't trust" section listing what it finds reliably.

## Files to split out

Keep `SKILL.md` walkable, around 350 lines. Push these behind pointers:

- `references/reviewer-profiles.md`: one section per reviewer covering what they block on, their recurring
  one-word comments, and a closing "pre-empt them by …" line. Build it from `summary.json`
  (`reviewers[].topThemes`, comments per review, CHANGES_REQUESTED rate) plus the evidence authors in
  `rules.json`. Reviewers are people, so describe reviewing patterns and not character, and use they/them
  unless the repo shows otherwise.
- `references/named-symbols.md`: the helpers, components, and config keys reviewers point at, from
  `summary.json` `namedSymbols` and each rule's `symbols`. At run time this earns its keep faster than
  anything else in the skill, because it turns "does this already exist?" into a lookup.
- `references/hot-paths.md`: optional. `summary.json` `hottestPaths` shows which files draw comments,
  which helps when a repo has a few chronically contested areas.

## The process block

An agent skims a checklist that carries no process. Open the generated skill with steps it runs:

1. Get the diff: `git diff <base>...HEAD`, three dots, base is the branch it will merge into.
2. Walk the sections in order. The top sections hold the blockers.
3. Before concluding something does not exist yet, search (`rg`, `fd`) and check
   `references/named-symbols.md`. Reviewers name the exact helper, and they will find it if you do not.
4. Report `file:line`, the rule, and the citation behind it. Separate blocking from should-fix from nit.
5. Flag what a diff cannot answer, such as product intent, regression scope, or whether a flow still
   works. Those go to the human as questions, not as findings.

## Description and invocation

The description does the invocation work, so spend it on triggers: the repo name, "review my PR", "review
like the team would", and the reviewer logins whose comments the user wants to pre-empt. Keep identity
claims in the body, where they cost nothing per turn.

## Two audiences, one choice

For a skill that stays inside the team, keep the logins. Attribution is the point. For one you publish,
replace them with role labels (`the infra reviewer`, `the frontend reviewer`) and drop the profile file.
Ask the user which case this is before you write a single name.
