---
name: <repo>-review
description: Self-review a <repo> change against the feedback this team actually leaves on its PRs — <top theme>, <second theme>, <third theme>, <fourth theme>. Use before opening or updating a PR in <repo>, when asked to "review like the team would", or to pre-empt comments from <reviewer logins>.
---

# <Repo> review: catch it before they do

Mined from **<n> pull requests in `<repo>` since <date>**, carrying **<n> human review comments**
across <n> reviewers. **<n> PRs** drew `CHANGES_REQUESTED`. Every rule below is something a reviewer
actually wrote; the author and PR are cited so you can check any claim.

Counts are approximate — they rank themes, they are not a census.

This complements `<the repo's own standards doc>`; it does not repeat it. What is here is what
reviewers keep re-typing anyway.

## Process

1. **Get the diff.** `git diff <base>...HEAD` — three dots. Base is normally `<default branch>`.
2. **Walk the sections in order.** They are ranked by how often the team raises each thing; the first
   few carry most of the `CHANGES_REQUESTED`.
3. **Before concluding something doesn't exist yet, search** (`rg`, `fd`) and check
   `references/named-symbols.md`. Reviewers name the exact helper; they will find it if you don't.
4. **Report `file:line`**, the rule, and the citation behind it. Separate blocking from should-fix
   from nit.
5. **Flag what the diff can't answer** — product intent, regression scope, whether flow X still works.
   Those are questions for the human, not findings.

Per-reviewer patterns: `references/reviewer-profiles.md`.

---

## 1. <Heaviest theme> — <n> comments, the #1 blocker

- **<Rule in the imperative, naming the mechanism.>** *"<verbatim quote>"* (<author>, PR<n>); also
  PR<n>, PR<n>.
- **<Rule.>** *"<quote>"* (<author>, PR<n>).
  - detect: `<rg pattern or concrete check>`
  - reuse: `<existing symbol>`

## 2. <Next theme> — <n> comments

- **<Rule.>** *"<quote>"* (<author>, PR<n>).

## <n>. Smaller recurring items

- **<Rule.>** *"<quote>"* (<author>, PR<n>).

## Bots — triage, don't trust

<What the repo's review bots reliably catch, and what to ignore. Delete this section if the repo has
no bot reviewers.>

## Reporting

- **Blocking** — <the corpus's blocking categories: security, permissions, data loss, correctness>.
- **Should fix** — <duplication, structure, missing tests, query cost>.
- **NIT** — naming, early returns, formatting.
- **Questions for the human** — product intent, regression scope, <repo-specific decisions>.

Cite `file:line`. When you invoke a rule, name the reviewer and PR it came from — that makes the
finding checkable instead of an assertion.
