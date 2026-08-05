# Security

## What this project touches

The scripts read from the GitHub API through your own authenticated `gh` CLI and write only to `data/` in
your working copy. They make no write calls to GitHub. The synthesis step pipes review comments to
whichever agent CLI you choose, so those comments leave your machine on that path. Pick a provider you
are allowed to send your repository's data to.

## Handling mined data

A corpus copies real people's review comments. Keep it out of version control (`data/` is gitignored),
keep it out of issues and pull requests, and delete it once you no longer need it. Mining a private
repository produces private data, so treat the folder with the same care as the repository it came from.

## Reporting a vulnerability

Report privately through **GitHub → Security → Report a vulnerability** on this repository, or open a
minimal issue saying only that you have a report and how to reach you. Keep exploitable detail out of
public issues.

Include what you did, what happened, and the impact you see. Expect an acknowledgement within a week.
Fixes ship in the default branch, crediting the reporter unless you prefer otherwise.

## Out of scope

- Vulnerabilities in `gh`, Node, or the agent CLIs. Report those upstream.
- Anything requiring a compromised local machine or a modified copy of these scripts.
- Wrong model output. That is a correctness bug: use the **Mined rule quality** issue template.
