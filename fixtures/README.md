# Fixtures

Synthetic data, invented from scratch. No real repository, no real person, no mined comments. The tests
run the pipeline against this instead of the network, and the corpus doubles as a worked example of the
JSONL shapes.

| Path | What it is |
| --- | --- |
| `corpus/raw/*.jsonl` | a four-PR corpus for `example-org/example-app`, with two bot records to exclude |
| `rules.verified.json` | rules whose quotes all appear in that corpus. `verify.mjs` must pass. |
| `rules.poisoned.json` | one altered quote, one citation to a PR that does not exist, one rule with no evidence. `verify.mjs` must fail with those three statuses. |

The poisoned file is the point: it proves the citation gate rejects bad rules instead of waving them
through. Keep it broken.
