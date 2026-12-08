---
name: work-order
description: Use at the start of any change that will need edits or commands - a feature, a fix, an issue, a multi-step task - before the first edit or command, and whenever the user types /work-order. Shows a one-screen work order (what it touches, the commands, outward actions, what still asks), turns the user's one yes into allow rules in .claude/settings.local.json, works through without prompts, reports back, and removes the rules when the change is done. Also use when the user says the change is done or merged. Not for questions, reading or one-step tasks.
---

# Work order: approve the scope once, then work through

The user approves a change's whole scope once, instead of one prompt per command. Claude Code enforces that approval through permission rules, so it's not only a promise. The project's own instructions (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`) win wherever they differ from this skill: what they say to ask about, still asks.

## 1. Look first, then write the work order

Read the task (the issue, the request) and the code it touches before writing anything. Then show one screen, in this shape, and wait for a yes:

```
<task>: work order

Touches (writes)
  src/billing/       the new rule and its tests
  docs/              what it changes for readers

Commands (local, no side effects)
  npm test                  typecheck and all tests
  npm run build             the build, to check it still builds
  git on <branch> only      checkout, add, commit, push

Outward (included in this yes)
  push the branch, open the pull request

Still asks every time
  deploys · secrets · repository or cloud settings · merging
  · new dependencies · anything not listed here

You get back: <the result to confirm: a pull request, a report, a screenshot>
```

- **Touches:** directories, not every file, each with what for. Nothing outside the project.
- **Commands:** each on its own line with what it's for, written the way you'll run them, so the rule matches. Only commands without side effects outside the project, plus the outward actions listed separately.
- **Outward:** what other people can see: pushing a branch, opening a pull request, replying to review comments. Leave out what the project says to ask about.
- **Still asks every time:** always deploys, secrets and tokens, settings of the repository or of any cloud account, merging, new dependencies or tools, deleting anything that isn't yours from this change, and anything not listed.
- **You get back:** what the user will confirm at the end.

If the user changes the list, show the new one. A plain yes approves it as shown.

If another workflow already asks for approval of a plan, put the work order on the same screen as that plan: one yes for both.

## 2. Turn the yes into allow rules

Add the work order's commands and paths as allow rules in `.claude/settings.local.json` at the project root: it's personal, so the rules never reach other people. Git ignores it on its own only when Claude Code itself created it, so check (below). Create the file if it's missing, keep everything already in it, and add only what the work order lists:

```json
{
  "permissions": {
    "allow": [
      "Bash(npm test)",
      "Bash(npm run build)",
      "Bash(git add:*)",
      "Bash(git commit:*)",
      "Bash(git checkout -b feat/billing-rule)",
      "Bash(git push -u origin feat/billing-rule)",
      "Edit(/src/billing/**)",
      "Edit(/docs/**)"
    ]
  }
}
```

- `Bash(cmd)` allows exactly that command; `Bash(cmd:*)` allows it with any arguments after it. Allow by prefix only when every possible ending is safe: `Bash(git push:*)` would allow a push to `main` too, so name the branch.
- `Edit(/path/**)` allows writing anything under that path. In `settings.local.json`, the leading `/` anchors it at the folder the session started in, not at the repository root. Use `/path` when the session started in the project root; otherwise use the absolute form, `//full/path/to/project/src/**`. Without a leading `/`, the path follows the current directory and stops matching after a `cd`.
- **A subagent in its own worktree** (`isolation: "worktree"`) works in a copy under `.claude/worktrees/<name>/`, with a name only known once it starts. The rules above don't reach that copy, so give each `Edit` rule a twin for it: `Edit(/src/billing/**)` and `Edit(/.claude/worktrees/*/src/billing/**)`. Say so on the work order: the twin covers every worktree under `.claude/worktrees/`, the user's own worktree sessions included, until the clean-up. Command rules need no twin: the subagent runs its commands from inside its worktree, written the same way.
- Never add rules for what "still asks": secrets, deploys, settings, merging. A `deny` rule always wins over `allow`, so don't try to work around one.
- Leave out rules already in the file: they're the user's, and step 5 must never remove them.
- Record what you added in `.claude/work-order.local.json`, so the clean-up works in a later session:

  ```json
  { "task": "#42 billing rule", "date": "2026-03-14", "added": ["Bash(npm run build)", "Edit(/src/billing/**)"] }
  ```

  When a subagent worked in its own worktree, add that worktree and its branches as soon as it reports back (its result names them), so the clean-up removes exactly that one:

  ```json
  { "task": "#42 billing rule", "date": "2026-03-14", "added": ["..."],
    "worktree": ".claude/worktrees/agent-a1b2c3", "branches": ["worktree-agent-a1b2c3", "feat/billing-rule"] }
  ```

- Check that git ignores both files, one at a time (`-q` takes a single path, and a check on several paths passes when any one is ignored):

  ```bash
  # Is the settings file ignored by git?
  git check-ignore -q .claude/settings.local.json &&

  # Is the work-order record ignored by git?
  git check-ignore -q .claude/work-order.local.json
  ```

  Claude Code ignores only `settings.local.json`, and only when it created that file itself, so the record usually isn't ignored yet. Ask before changing `.gitignore`, proposing one line that covers both: `.claude/*.local.json`.
- One work order at a time per project: if a record is already there, finish or clean up that one first, and ask.

Then list the rules you added, in one short block, so the user sees exactly what the yes allows. If a listed command still prompts, the rule doesn't match how the command was written. Fix the rule, or approve that prompt; don't rephrase the command to slip past a rule.

## 3. Work through

Do the whole change without asking for anything on the work order. Run the project's checks before reporting.

**Something not on the list** (a new directory, a command, an outward action): stop and ask once, in plain words: what, why, and whether to add it to the work order. Don't look for another way to do it.

**Every ask that remains is readable.** Every command on its own line, `cd` included, with a short `# what it's for` comment above it and a blank line after it:

```bash
# Go to the project
cd ~/projects/billing &&

# Update main
git checkout main &&
git pull &&

# Delete the merged branch
git branch -d feat/billing-rule
```

Steps that belong together (`checkout` and `pull`) can share one comment, still one command per line. A line ending in `&&`, then blank and comment lines, then the next command works in bash and zsh.

## 4. Report back

One message:
- what's ready: the link or the result to confirm;
- what changed, in plain words;
- how it was checked: tests, a real run, screenshots;
- anything not done, and why;
- what waits on the user: merging, settings, secrets.

## 5. When the change is done

When the user says it's merged, accepted or dropped, read `.claude/work-order.local.json` and remove exactly the rules listed under `added` from `.claude/settings.local.json`, leaving everything else as it was. If the settings file is then empty, delete it. If the record names a `worktree`, remove exactly that one (`git worktree remove <worktree>`), asking first if it holds anything uncommitted; never pick one from `git worktree list`, where other sessions' worktrees live too. Then show the `git branch -D` command for each of the record's `branches` and ask before running them: `-D` deletes commits that may exist nowhere else, and it's still the right flag after a squash merge, where `-d` refuses. Delete the record. Say which rules you removed. No record: nothing to clean up; don't guess which rules were added. Nothing carries over to the next change: each change gets its own work order.

## Never

- Add an allow rule the user didn't approve, or one for secrets, deploys, settings or merging.
- Touch `deny` rules, or the shared `.claude/settings.json`.
- Remove a rule that isn't in the record's `added` list, or a worktree or branch the record doesn't name.
- Treat a yes for one change as a yes for the next.
