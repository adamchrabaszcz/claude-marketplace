---
name: plan-build
description: Use for a change that needs design decisions or touches data, rules or several parts of a project - a feature, a non-trivial fix, a refactor - before the first edit, and whenever the user types /plan-build. Plans with a pitfall pass (everything the change reaches, what must match across parts, existing data and users, where it runs, edges and failures, the project's rules, tests and live checks), puts all decisions and the work order on one screen for one yes, has a builder subagent do the work on a model picked for the task, reviews the result against the plan, allows at most two fix rounds, and reports back with the pull request. Not for questions, reading, or small fixes with nothing to decide (use work-order alone).
---

# Plan, build, review: one yes, few surprises

Surprises found halfway through building cost far more than the same questions asked before it starts. So this skill traces the change through the project first, asks every question at once, and then lets a builder work through without coming back, except when something truly wasn't planned.

The project's own instructions (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `docs/`) win wherever they differ from this skill. Read them first: they say which checks to run, what the review looks for, what runs where, and how changes reach the repository.

## 1. Plan, with a pitfall pass

Read the task and the code it touches. Then go through this list for the change, and write down what you find. An item that doesn't apply is skipped, not padded.

- **Everything the change reaches.** For each thing it changes (a function, field, setting, API, schema, file format, message, UI text), search the whole project for what reads or writes it: other modules, tests, scripts, docs, CI, config. Follow every reader transitively, through what it passes on, down to the scoring or output it feeds, not one level. All of them have to still agree. A builder that finds a reader the plan missed means the plan was short.
- **Things that must match across parts.** The same thing meaning the same everywhere: units and formats, time zones, encodings, ranges and limits, IDs and names, the shape of a contract between two parts (API, schema, event, file). Say what each place uses.
- **What already exists.** Stored data, caches, saved settings, versions already deployed or installed, other services or people relying on today's behaviour: what happens to them, and is a migration or a compatible step needed?
- **Where it runs and how it gets there.** Each environment, platform or process that runs the code, what it can reach, and the build, deploy or release step the change needs in each.
- **Edges and failures.** Empty, missing, invalid, very large or slow input, one bad item in a batch, an outside service that refuses or times out, a partial failure, missing permissions, two things at once.
- **The project's rules.** What it states about security, privacy, accessibility, performance, cost and quotas, licences, conventions, and what to always ask about.
- **Proof.** The tests that cover it, the new ones it needs (each fails without the change), and what only a live check shows: a real run, a screenshot, a value checked against its source.

Then list **every decision** the change needs: a design choice, wording, placement, a threshold, a trade-off, anything the pitfall pass turned up. Give each one options and a recommendation. All decisions go in one batch; a question that comes up later means the pass missed something, so note it for the next plan.

Keep the plan where the project keeps plans. If it says nothing, use a git-ignored `.plan/<topic>.md`, and ask before adding `.plan/` to `.gitignore`. Plans don't go into the repository; what comes out of them does (decisions costly to reverse into the project's decision records, follow-up work into issues).

## 2. Pick the builder's model

The plan picks the model for each build task and says why in one line. The user can change it with the same yes.

| Model | For |
| --- | --- |
| **Opus** | scoring, ranking or safety logic; refactors across several parts; data traced across layers; anything the pitfall pass left as an open risk |
| **Sonnet** | contained work with every decision already taken: UI, wording, tests, one module, docs |

When unsure, pick Opus. Small or mechanical tasks you can do faster yourself than you can brief: do them yourself, and say so in the plan. A change split into several build tasks can use a different model for each.

## 3. One screen, one yes

Show the plan's decisions, the model with its reason, and the work order together, and wait for one yes. The work order comes from the `work-order` skill: follow it for the screen, the allow rules it adds and their clean-up. Add to the work order:

- the builder's worktree (step 4): each edit rule with its twin under `.claude/worktrees/*/`, as the `work-order` skill describes;
- the branch the builder will commit on.

A yes approves the plan with its recommendations, the models and the work order, as shown. If the user changes something, show the new screen. Record the answers in the plan.

## 4. Build

Start the builder: the `builder` agent of this plugin (agent type `work-order:builder`), with the model the plan picked, and `isolation: "worktree"` so it works in its own copy of the project, under `.claude/worktrees/`. Claude Code keeps it there: it can't write to the user's checkout, so the user can keep working meanwhile. Its branch lives in the same repository, so the review and the push below run from the main checkout. If an edit in the worktree still prompts, a twin rule is missing or wrong: fix the rule, don't approve around it.

The builder knows nothing of this conversation, so its brief stands on its own:

```
Task: <one sentence: what to build and why>
Branch: <type>/<topic>, from the latest main, created in your worktree.
  Commit there; don't push.
Read first: <the project's instruction files, and the files it changes>
Change:
  <file>: <what changes in which function, class or section>
  ...
Decisions (taken, don't reopen):
  <each decision and its answer>
Pitfalls found: <what the pitfall pass found: what else reads or writes it,
  what must match, existing data, where it runs, edges>
Tests: <tests to add or update, and the commands to run>
Commands: run them bare (no cd into your folder); Read, Edit and Write tools
  for files (no cat/head/tail/sed -n, redirects, sed -i or heredocs into files;
  temp folders are fine); no pipes around npm, npx, git, gh; several commands
  one per line ending in &&, a # comment above each group, a blank line between
  groups, and never a semicolon between commands. No inline scripts over a line
  (a script file with a comment instead); never aim a tool at / or ~; don't push
  to a branch whose pull request is merged.
Done when: <the checks that must pass>
Stop and return a question when: anything here is unclear or wrong, a needed
  change isn't listed, a test fails outside this change, or an edit or command
  prompts or is refused. Commit what you have on the branch first (a work-in-
  progress commit is fine), so your worktree is kept. A hook block that comes
  with its fix isn't a refusal: apply the fix and go on. Don't work around a
  prompt: edit files only with the edit and write tools, never with shell scripts.
Report: what changed, the commands run and their results, anything left open.
```

While it works, wait. When it comes back, add its worktree and branches to the work order's record, as the `work-order` skill describes, so the clean-up removes exactly those. When it returns a question instead of a result, answer it if the plan already answers it; otherwise it's a decision for the user: ask, then send the answer to the same builder.

To resume it, send the answer as a message to that same builder, not a new one. It resumes with its context, in its kept worktree: it committed its work before returning, so the worktree wasn't deleted. A builder can't wait for a reply while it runs (a message reaches it only after its next tool call), so it returns with its question instead of asking mid-run.

## 5. Review

First, `git status` in the main checkout: the builder works in its worktree, so nothing outside `.claude/` should show here (the worktree folder and the work-order record may, as untracked files, when the project doesn't ignore `.claude/`). If something else does, say so before reviewing.

Review the builder's work yourself, on the diff against main (`git diff main...<branch>`), not on its report:

- every decision in the plan is built as decided, and nothing else is in the diff;
- everything the pitfall pass found that the change reaches still agrees;
- the project's review checklist, if it has one;
- correctness and edge cases, security, leftover debug code, docs that still match;
- the tests would fail without the change, and the project's checks pass (run them).

## 6. Fix, at most twice

Send what the review found to the same builder (it keeps its context), as a list: what's wrong, where, and what right looks like. Review again. After **two** fix rounds, stop: anything still open goes to the user with what was tried, not into a third round.

## 7. Pull request and report

Deliver the change the project's way: its own instructions, or a skill that handles issues, branches and pull requests if one is installed. Otherwise push the branch and open a pull request. In a project without a hosted repository, the report is the result.

Then one short message:

- what's ready: the link;
- what changed, in plain words;
- how it was checked: tests, live checks, screenshots;
- what's open, and why;
- what waits on the user.

If the repository has an automated review, it stays the final gate. Fix what it finds the same way, and ask it for another pass at most once.

## Never

- Start building before the yes, or with a decision still open.
- Let the builder guess, or reopen a decision the user took.
- Review from the builder's report instead of the diff.
- Go into a third fix round without asking.
- Put project-specific names, paths or rules into this skill: they come from the project at plan time.
