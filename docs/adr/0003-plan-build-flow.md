# 0003. plan-build: a pitfall pass before building, a builder picked per task, two fix rounds

- Status: Accepted
- Date: 2026-12-07

## Context
On larger changes, most of the cost came from surprises found while building: one quantity stored in two scales, data from different time spans combined, a batch refused because of one outside item, questions about placement and thresholds asked one at a time halfway through. Each one stopped the work, needed a decision, and grew the main session's context. Almost all of them could have been found before the first edit by following the changed data through the project.

The `work-order` skill already turns one yes into the permissions for a change. It doesn't say how to get to a plan worth saying yes to, or who builds it.

## Decision
A second skill in the `work-order` plugin, `plan-build`, for changes with something to decide:

1. **Plan with a pitfall pass:** everything the change reaches, what must match across parts (units, formats, time zones, contracts), existing data and the people or services relying on it, where it runs and how it ships, edges and failures, the project's rules, the tests that prove it and what to check live. The list is generic on purpose: the examples that led to it (scales, time spans) are cases of "what must match", not the list itself. All decisions in one batch, each with a recommendation.
2. **One screen, one yes:** the decisions, the builder's model with its reason, and the work order.
3. **A `builder` agent** in the plugin builds from a brief that stands on its own, in its own worktree (covered by twin edit rules since 2026-12-08, see Changed below). It never guesses: anything the brief doesn't cover comes back as a question.
4. **The model is picked per task by the plan**, not fixed: Opus for scoring, safety, refactors across several parts, data traced across layers and open risks; Sonnet for contained work where every decision is taken. The user can change it with the same yes.
5. **The main session reviews the diff** against the plan and the project's checklist, and sends findings back to the same builder. **At most two fix rounds**; what's still open goes to the user.
6. The change is delivered the project's way, with a short report.

The skill names no project: checks, review lists, where things run and how changes ship come from the project's own instructions at plan time.

## Consequences
- More time before the first edit, less after it. A plan that keeps missing things shows up as late questions, and the pitfall list gets tuned from them.
- The main session keeps judgement and review; the building happens in the builder's context, so the main one stays small. A cheaper model does the well-specified tasks.
- The rules of thumb for the model are a first guess, to be tuned on real tasks; a third model (for mechanical edits) can be added later.
- Unknown until the first run: whether `work-order`'s edit rules, anchored at the folder the session started in, also cover edits in the builder's worktree. If they don't, the skill falls back to building on the branch in the main checkout. (Answered 2026-12-08, see Changed.)
- `work-order` stays the small approval step and works on its own; `plan-build` uses it and doesn't change it. (Changed 2026-12-08, see Changed.)

## Changed (2026-12-08)
- **The first run answered the open question: the edit rules didn't reach the worktree.** The builder's copy sat under `.claude/worktrees/agent-<id>/`, and rules like `Edit(/src/**)`, anchored at the session's folder, didn't match it, so every edit prompted. The name is random, so it can't be written into the rules in advance, and a builder started without a worktree can't move into one the main session made.
- **So the builder keeps its worktree, and each edit rule gets a twin:** `Edit(/.claude/worktrees/*/src/**)`. A test run showed it working: no prompts for edits, commands or commits in the worktree, and Claude Code itself refused the builder's write to the main checkout. That beat the fallback (building in the main checkout), which would have let the user's uncommitted changes slip into the builder's branch. `work-order` now writes the twins, records the builder's worktree and branches, and removes exactly those in its clean-up (asking before deleting a branch), which changes it after all, in a small way. The twin covers any worktree under `.claude/worktrees/`; the rules only live as long as the work order.
- **The builder never works around a prompt.** In the same run it went on editing through Python scripts in the shell, which prompted again and again. It now edits only with the edit and write tools, and an edit or command that prompts or is refused means stop and return a question.
