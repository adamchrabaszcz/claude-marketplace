# 0004. Command rules that can be checked are enforced by a hook

- Status: Accepted
- Date: 2026-12-11

## Context
Rules about commands lived only in instructions and briefs, and they slipped. A builder agent starts without the main session's context: it `cd`'d into the folder it was already in, read files with `cat`, and ran long `node -e` one-liners nobody can read in an approval prompt. Each slip cost a prompt, a retry or a review round, and the same rule had to be repeated in every brief.

The `work-order` builder had a second problem. Its brief said "stop and return a question", but returning ends the builder, and Claude Code deletes its worktree when nothing in it is committed. Two ways were considered:

- (a) the builder asks the main session through a message while it keeps running. Checked live, it fails: a reply reaches a builder only after its next tool call, it can't wait for one (foreground sleep is blocked), and a builder that returns with nothing committed loses its worktree.
- (b) the builder commits what it has on its branch before returning a question, so the worktree is kept, and the answer goes to the same builder, which resumes there.

## Decision
Rules that can be checked are enforced by a `PreToolUse` hook in a plugin, `house-rules`. The rest stay in instructions. A builder with a question commits first (option b).

- **On by default, each switchable.** Every rule has a slug; a config file switches it off.
- **Personal rules stay outside the repository**, in config: `$CLAUDE_CONFIG_DIR/house-rules.json` (or `~/.claude/house-rules.json`) and a project's `.claude/house-rules.local.json`. They hold blocked hosts, blocked content per file glob and rules switched off. The two merge as a union, so a project can't switch a rule back on. The hook never lets an agent edit them.
- **A block goes back to the agent with the fix** (exit code 2, the reason on stderr), so it corrects itself. It can't be approved through a prompt: when the user wants the command anyway, they run it themselves with `!`, or switch the rule off.
- **It fails open.** A crash, bad input or a command it can't parse lets the call through, with a warning for a crash or a broken config file.
- `work-order`'s builder and the brief template state the same rules in words, so a builder knows them before the first block, and treat a block that comes with its fix as something to apply, not a refusal to stop on.

## Consequences
- A false block costs the agent one retry; a missed case costs what it did before. The parser covers quotes, heredocs, `$(…)` and multi-line chains, and the tests pin the commands used all the time (`"$(cat <<'EOF' … EOF)"`, `find -exec … \;`, `2>&1`, `> /dev/null`, `ls | head`).
- Every matched tool call starts Node, about 50 ms. The network is used only on `git push`, where `gh` checks whether the branch's pull request is merged; without `gh`, or on an error or timeout, the push passes.
- Node must be on `PATH`; without it the hook fails and the call goes through. Windows isn't supported (paths and shell parsing are POSIX).
- A new rule needs a slug, a block message with its fix, tests that must block and must pass, and a row in the README.
