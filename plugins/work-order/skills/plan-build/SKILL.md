---
name: plan-build
description: Use for a change that needs design decisions or touches data, rules or several parts of a project - a feature, a non-trivial fix, a refactor - before the first edit, and whenever the user types /plan-build. Plans with a pitfall pass (every user of a changed value, units, time windows, where code runs, the project's rules, tests, live checks), puts all decisions and the work order on one screen for one yes, has a builder subagent do the work on a model picked for the task, reviews the result against the plan, allows at most two fix rounds, and reports back with the pull request. Not for questions, reading, or small fixes with nothing to decide (use work-order alone).
---

# Plan, build, review: one yes, few surprises

Surprises found halfway through building cost far more than the same questions asked before it starts. So this skill traces the change through the project first, asks every question at once, and then lets a builder work through without coming back, except when something truly wasn't planned.

The project's own instructions (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `docs/`) win wherever they differ from this skill. Read them first: they say which checks to run, what the review looks for, what runs where, and how changes reach the repository.

## 1. Plan, with a pitfall pass

Read the task and the code it touches. Then go through this list for the change, and write down what you find. An item that doesn't apply is skipped, not padded.

- **Every user of a changed value.** For each value, field, function, setting or file format the change touches, search the whole project for everything that reads or writes it: other modules, tests, scripts, docs, CI, config. A change is safe only when all of them still agree.
- **Units and scales.** The same quantity in two units, two scales or two formats (cm and mm, 0-1 and 0-100, local time and UTC, raw and rounded). Say which one each place uses.
- **Time windows and ranges.** What period, range or batch each piece of data covers, and whether two that get combined actually cover the same one.
- **Where the code runs.** Which parts run where (a browser, a server, a scheduled job, a build, a deploy step), what each one can reach, and what the change has to update in each.
- **Inputs that can fail.** One bad, missing or out-of-range item in a batch, an empty list, an external service that refuses or times out.
- **The project's rules.** Safety rules, budgets and limits (free tiers, quotas, rate limits), privacy, and what the project says to always ask about.
- **Tests that prove it.** Which existing tests cover it, which new ones it needs, and which would fail without the change.
- **What to check live.** What a test can't show: a real run, a screenshot, a value checked against its source.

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

- the builder's worktree, if it uses one (step 4): its edits must be allowed too;
- the branch the builder will commit on.

A yes approves the plan with its recommendations, the models and the work order, as shown. If the user changes something, show the new screen. Record the answers in the plan.

## 4. Build

Start the builder: the `builder` agent of this plugin (agent type `work-order:builder`), with the model the plan picked, and `isolation: "worktree"` so it works in its own copy of the project. If the first edit in the worktree prompts even though the work order allowed it, the allow rules don't reach the worktree: fix the rule if you can see why, otherwise run the builder without a worktree, on the branch in the main checkout.

The builder knows nothing of this conversation, so its brief stands on its own:

```
Task: <one sentence: what to build and why>
Branch: <type>/<topic>, from the latest main. Commit there; don't push.
Read first: <the project's instruction files, and the files it changes>
Change:
  <file>: <what changes in which function, class or section>
  ...
Decisions (taken, don't reopen):
  <each decision and its answer>
Pitfalls found: <users of changed values, units, windows, where code runs>
Tests: <tests to add or update, and the commands to run>
Done when: <the checks that must pass>
Stop and return a question when: anything here is unclear or wrong, a needed
  change isn't listed, a test fails outside this change, or a command isn't
  allowed. Don't work around it.
Report: what changed, the commands run and their results, anything left open.
```

While it works, wait. When it returns a question instead of a result, answer it if the plan already answers it; otherwise it's a decision for the user: ask, then send the answer to the same builder.

## 5. Review

Review the builder's work yourself, on the diff against main (`git diff main...<branch>`), not on its report:

- every decision in the plan is built as decided, and nothing else is in the diff;
- every user of a changed value, found in the pitfall pass, still agrees;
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
