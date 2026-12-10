# Contributing to Banner Plus

Thanks for helping. This page covers how changes get from an idea to
everyone's bookmark. [`README.md`](README.md) covers what the program does and
how the code is laid out. If you work with a coding agent, it reads
[`CLAUDE.md`](CLAUDE.md), which holds the same rules in a shorter form.

## Student data

This tool shows named students with photographs, majors, schedules and grades.
That is FERPA-protected data, and **none of it goes into this repository or
onto GitHub**. That covers commits, issues, pull requests, comments, screenshots
and pasted console output.

- Screenshots go through the test stub (`test/stub.py`), which serves invented
  students, and never through real Banner. If only real Banner shows the
  problem, describe it in words and replace every name, UIN and face.
- Don't paste network responses from a real session. Give the shape instead:
  field names and types. The dev recorder (`python3 bookmarklet/devserve.py`,
  then **Record Banner (dev)**) records exactly that and no values.
- The `.gitignore` keeps out `*.html`, `*.pdf`, `*.csv` and `*.json` so a
  stray export can't be added by accident. Don't force-add past it.

The repository is public, so anything posted here can be read by anyone.

## Branches and releases

| Branch | What it is | Who merges into it |
| --- | --- | --- |
| `main` | The live version. Every regular bookmark runs it on its next click. | The maintainer, from `testing` |
| `testing` | Changes merged for trial. Served at `/testing/`. | Anyone, through a pull request with green tests |
| `your-branch` | Your work in progress | — |

A change goes through four steps:

1. **Branch from `testing`**, named for the change, for example
   `fix-term-dropdown` or `free-time-weekends`.
2. **Open a pull request into `testing`.** The Test workflow runs the
   end-to-end suite on it. Merge it once the suite passes.
3. **Try it on real Banner** with the testing version (see below). Merging
   into `testing` deploys it automatically, within a minute or two.
4. **The maintainer promotes it to `main`** with a pull request from `testing`
   into `main`. Merging that one is the release.

### Versions

Releases are numbered with [semver](https://semver.org): `MAJOR.MINOR.PATCH`.
A fix is a patch, a new feature a minor, and a change that takes something
away or makes people relearn a screen a major. After merging the promotion,
the maintainer tags `main` and pushes the tag:

```bash
git switch main && git pull
git tag v1.2.0 && git push origin v1.2.0
```

Pushing the tag deploys again and publishes a GitHub Release listing the
commits since the last one. Nothing in the repository holds the number:
`bookmarklet/build.py` reads it from the tag. A build anywhere other than the
tagged commit (testing, a dev build, `main` between releases) adds its commit,
as in `1.2.0+abc1234`. Settings shows the number at the foot of the drawer.

`main` is protected. Nobody pushes to it directly, and a pull request into it
needs the tests to pass and the maintainer's approval. Never open a pull
request from a feature branch straight into `main`.

### Running the testing version

You don't need a second bookmark:

- **Settings switch.** Open Banner Plus, click ⚙, and tick **Use the testing
  version**. It switches at once, turns the toolbar coral with a
  **TESTING VERSION** badge, and stays on until you untick it. The choice is saved per browser
  and per Banner host.
- **A dedicated bookmark**, if you'd rather keep both side by side: install it
  from <https://mgrau.github.io/banner_plus/testing/>.

The GPA bridge tab on Student Self-Service runs whichever build its own
bookmark loaded. If a change touches the bridge (`65-bridge`), use the testing
bookmark in both tabs.

## Making a change

```bash
git switch testing && git pull
git switch -c my-change
python3 bookmarklet/devserve.py      # dev bookmark at http://127.0.0.1:8765/
```

The dev bookmark loads your working copy straight from disk on every click:
edit, save, then click the bookmark. It ignores the testing switch.

Before you open a pull request:

```bash
python3 test/run.py                  # needs Google Chrome
```

If you change behaviour, add or update a check in `test/run.py`. If Banner
does something new, teach `test/stub.py` to do it too. The README's "Tests"
section explains why the suite drives a real browser.

### House style

- `bookmarklet/src/*.js` are fragments of one program. Each must parse on its
  own: function and `var` declarations only, never half a function. Write ES5
  (`var` and `function`, with no arrow functions, `let` or `const`), to match
  the code that's already there.
- Fragments 10–60 never touch the DOM. Fragments from 70 onwards draw.
- Comments explain *why*, not what. Most comments here record a decision or
  a trap Banner set, so keep them accurate when you change the code below them.
- `docs/` is build output and git-ignored. Don't commit it.
- `55-planner.js` is a contract with
  [semester-planner](https://github.com/mgrau/semester-planner). Change both
  ends, or neither.
- Commit messages: a short imperative subject in sentence case ("Sort the
  Admitted column by the calendar"), then a body saying what changed and why.

## Issues and suggestions

Use the templates under **New issue**:

- **Bug**: what you did, what you expected, and what happened, with no
  student data.
- **Suggestion**: the question you were trying to answer, and what you had to
  do instead. Describe the problem before the solution.

Labels such as `bug`, `enhancement` and `question` are fine for sorting.
Discussion that isn't tied to a ticket can go in an issue labelled `question`.
