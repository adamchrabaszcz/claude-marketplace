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
3. **A `builder` agent** in the plugin builds from a brief that stands on its own, in its own worktree. It never guesses: anything the brief doesn't cover comes back as a question.
4. **The model is picked per task by the plan**, not fixed: Opus for scoring, safety, refactors across several parts, data traced across layers and open risks; Sonnet for contained work where every decision is taken. The user can change it with the same yes.
5. **The main session reviews the diff** against the plan and the project's checklist, and sends findings back to the same builder. **At most two fix rounds**; what's still open goes to the user.
6. The change is delivered the project's way, with a short report.

The skill names no project: checks, review lists, where things run and how changes ship come from the project's own instructions at plan time.

## Consequences
- More time before the first edit, less after it. A plan that keeps missing things shows up as late questions, and the pitfall list gets tuned from them.
- The main session keeps judgement and review; the building happens in the builder's context, so the main one stays small. A cheaper model does the well-specified tasks.
- The rules of thumb for the model are a first guess, to be tuned on real tasks; a third model (for mechanical edits) can be added later.
- Unknown until the first run: whether `work-order`'s edit rules, anchored at the folder the session started in, also cover edits in the builder's worktree. If they don't, the skill falls back to building on the branch in the main checkout.
- `work-order` stays the small approval step and works on its own; `plan-build` uses it and doesn't change it.

## Changed (2026-12-08)
- **The builder works in the main checkout, not a worktree.** The first run answered the open question: `work-order`'s edit rules didn't match the worktree's copy under `.claude/worktrees/`, so every edit prompted. The builder now runs without `isolation: "worktree"`, on its branch in the main checkout, where the rules match as written. The main session waits for it anyway, so a separate copy gained nothing. Two builders at once (a worktree each) waits for rules that cover `.claude/worktrees/*/...`, tested first.
- **The builder never works around a prompt.** In the same run it went on editing through Python scripts in the shell, which prompted again and again. It now edits only with the edit and write tools, and an edit or command that prompts or is refused means stop and return a question.
