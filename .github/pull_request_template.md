## What changed & why

<!-- Name the mechanism: the script, function, prompt, or config key you touched, and the effect it has
on the output. One or two sentences. -->

## How it was verified

<!-- Commands you actually ran. Real runs, not intentions. -->

```
node --check scripts/<file>.mjs
node scripts/<stage>.mjs --repo <owner>/<name> ...
```

## Output quality

<!-- Required when you touch mining, scoring, prompts, clustering, or verification.
Paste the verify.mjs numbers before and after, from the same repo and window. -->

|  | before | after |
| --- | --- | --- |
| quotes checked |  |  |
| verified (%) |  |  |
| rules fully backed |  |  |
| rule count |  |  |

## Checklist

- [ ] One concern in this pull request
- [ ] No new runtime dependency (or the description argues for it)
- [ ] No corpus data, dumps, or private repository content included
- [ ] Prose reads plainly: leads with the point, no filler
- [ ] Docs updated when a flag, path, or output shape changed
