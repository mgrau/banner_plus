# Banner Plus: instructions for coding agents

A bookmarklet that draws a workspace over Ellucian Banner 9 Faculty
Self-Service. Read `README.md` for what it does and how the code is laid out,
and `CONTRIBUTING.md` for the full contribution process. This file holds the
rules you must not break.

## Hard rules

1. **No student data, ever.** Real names, UINs, photographs, grades,
   schedules and raw Banner responses never go into commits, issues, PR
   descriptions, comments, test fixtures or screenshots. The repository is
   public. Use `test/stub.py`'s invented students. Describe a real Banner
   response by its shape (field names and types), never by its values. Don't
   force-add files the `.gitignore` excludes (`*.json`, `*.html`, `*.csv`,
   `*.pdf`).
2. **Work on a branch off `testing`, and open your PR into `testing`.** Never
   push to `main` or `testing` directly, and never open a PR into `main`.
   Promoting `testing` to `main` is the maintainer's release step.
3. **Run `python3 test/run.py` before you open or update a PR**, and say in the
   PR that it passed. It needs Google Chrome; set `$CHROME` if Chrome isn't at
   the macOS default path. If you can't run it, say so in the PR rather than
   implying it passed.
4. **Don't commit `docs/`.** It's build output. CI builds and deploys it.

## Code conventions

- `bookmarklet/src/NN-name.js` are concatenated in numeric order into one
  IIFE by `bookmarklet/build.py`. Every fragment must parse on its own:
  top-level `function` and `var` declarations only, with no top-level
  `return`.
- ES5 only: `var` and `function`, with no arrow functions, `let`, `const`,
  classes or modules. Match the code that's already there.
- 10–60 are the data layer and never touch the DOM. 70 and up draw. The
  bundle stops at 70 on the student host (the GPA bridge, `65-bridge.js`),
  and `15-channel.js` can hand over to the testing build before anything runs.
- Comments explain *why*: a decision, or a trap Banner set. Keep them true
  when you change the code under them. Don't add comments that only restate
  the code.
- `55-planner.js` is a versioned contract with the separate
  `semester-planner` repo. Don't change the payload shape unless you're asked.
- Banner endpoint names and quirks are in `ENDPOINTS.md`. Don't guess
  endpoint names. When you find a new endpoint, record it there.

## Tests

- End-to-end only: `test/run.py` drives the real bundle in headless Chrome
  against `test/stub.py`. Each check is a JS snippet in `CHECKS` that returns
  `true` or a reason for failing. Use `waitFor`, never fixed sleeps.
- `python3 test/run.py --only <substring>` runs a subset.
- New behaviour gets a new check. If Banner does something new, make the stub
  do it too.

## Workflow commands

```bash
git switch testing && git pull && git switch -c <short-topic>
python3 bookmarklet/devserve.py          # dev bookmark, live from src/
python3 test/run.py
gh pr create --base testing --fill       # then edit the body to follow the template
gh issue create --template bug.yml       # or suggestion.yml
```

Commit messages: a short imperative subject in sentence case, with no
`feat:` prefixes, then a body explaining what changed and why.
