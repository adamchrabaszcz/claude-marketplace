# Claude Marketplace

A collection of Claude Code plugins for various frameworks and tools.

## Available Plugins

### symfony-developer

A comprehensive Claude Code plugin for Symfony 7.x development featuring:

- **symfony-7-developer agent**: An expert Symfony developer agent with deep knowledge of Symfony 7.x architecture, Doctrine ORM, testing, and best practices

**Installation:**
```
/plugin marketplace add adamchrabaszcz/claude-marketplace
/plugin install symfony-developer@adams-claude-marketplace
```

Renamed from `claude-symfony-plugin`, because names starting with `claude-` are reserved for Anthropic's own plugins. If you installed it under the old name, uninstall that (`/plugin uninstall claude-symfony-plugin@adams-claude-marketplace`) and install `symfony-developer`.

### github-steward

Sets GitHub repositories up and keeps work in them tidy. Language-agnostic; uses the `gh` CLI.

- **deliver** skill: the working loop for any change.
  - A plan first, approved by you.
  - An issue for every task, and one branch and one small PR per change, each from the latest `main` and mergeable on its own.
  - Checks and a self-review before committing; Conventional Commits; PRs that close their issue.
  - After fixing what the Claude review found (blocking or should fix), it asks for another pass with `@claude review`.
  - A test merge of all open PRs before reporting back.
- **onboard** skill: "let's start working on ABC" creates the repository, private or public, already set up: AGENTS.md, CONTRIBUTING, docs and decision records, issue and PR templates, CI, the format check, releases, the Claude review, Dependabot and the GitHub settings. It also audits an existing repository and fills what's missing.
- **go-public** skill: takes a private repository public safely. It scans the whole history, every issue, pull request and comment (edit history included) for secrets and personal data, fills what a public repository needs, and turns on the public settings once you've switched.

**Needs:**
- The [`gh`](https://cli.github.com) CLI, logged in with the `repo` and `workflow` scopes.
- For the Claude review in the repositories it sets up: the [Claude GitHub App](https://github.com/apps/claude) covering them, and a token from `claude setup-token` set as each repository's `CLAUDE_CODE_OAUTH_TOKEN` secret. The skill asks for both when it gets there; the token is typed at a prompt, never pasted into the chat.
- On GitHub's free plan, private repositories share 2,000 Actions minutes a month (CI and the review both count), and can't have a branch ruleset. Public repositories have neither limit.

**Installation:**
```
/plugin marketplace add adamchrabaszcz/claude-marketplace
/plugin install github-steward@adams-claude-marketplace
```

### work-order

Approve a change's whole scope once, instead of one prompt per command. Works in any project, with or without GitHub.

- **work-order** skill: at the start of a change, Claude shows a one-screen work order.
  - It lists what the change touches, the commands (each with what it's for), outward actions, what still asks every time, and what you get back.
  - Your yes becomes allow rules in the project's `.claude/settings.local.json` (personal, ignored by git), so Claude Code enforces it.
  - Claude works through, stops and asks once for anything not on the list, and reports back.
  - The rules it added are recorded in `.claude/work-order.local.json`, so when the change is done, exactly those are removed, even in a later session.
  - Deploys, secrets, settings, merging and new dependencies always still ask.
- **Readable asks:** chained commands go one per line, with a `# what it's for` comment above each.
- **plan-build** skill: for changes with something to decide, so the questions come before the building, not during it.
  - A pitfall pass first: everything the change reaches, what must match across parts (units, formats, time zones, contracts), existing data and users, where it runs and how it ships, edges and failures, the project's rules, the tests that prove it and what to check live.
  - All decisions on one screen with recommendations, the builder's model and why, and the work order: one yes.
  - A **builder** agent builds from a brief that stands on its own, in its own worktree, on the model the plan picked (Opus for risky or cross-cutting work, Sonnet for contained, fully decided work). It never guesses; anything not in the brief comes back as a question.
  - Claude reviews the diff against the plan; at most two fix rounds, then what's still open comes back to you. Then the pull request and a short report.
  - `/plan-build` starts it by hand. Why it works this way: [ADR 0003](docs/adr/0003-plan-build-flow.md).

**Switching it on and off:** Claude Code turns plugins on and off per settings file, and the more specific file wins:

| Scope | File |
| --- | --- |
| You, in every project | `~/.claude/settings.json` |
| A project, for everyone working in it | `<project>/.claude/settings.json` |
| A project, only for you | `<project>/.claude/settings.local.json` |

```json
{ "enabledPlugins": { "work-order@adams-claude-marketplace": false } }
```

With the plugin on, it starts by itself when you hand Claude a change. `/work-order` starts it by hand.

**Installation:**
```
/plugin marketplace add adamchrabaszcz/claude-marketplace
/plugin install work-order@adams-claude-marketplace
```

### house-rules

Enforces the command rules that can be checked. A `PreToolUse` hook looks at every Bash, Edit, Write, MultiEdit, NotebookEdit, WebFetch, Grep and Glob call, subagents' included. A call that breaks a rule is blocked and goes back to the agent with what's wrong and the fix, so it corrects itself without asking you.

| Rule | Blocks | Instead |
| --- | --- | --- |
| `no-cd-here` | `cd` or `pushd` into the folder you're in, or below it | the command run bare, paths as arguments |
| `readable-chains` | more than one command without the layout; any `;` | each command on its own line ending with `&&` (or `\|\|`, the last without), a `# what for` comment above each group, a blank line between groups |
| `no-pipes-around-tools` | a pipe with `npm`, `npx`, `git` or `gh` on either side | the tool's own flags (`--jq`, `-n`, `--format`, `--json`) |
| `read-with-read` | `cat`, `head`, `tail`, `less`, `more`, `sed -n` on a file (`tail -f` is fine) | the Read tool |
| `write-with-edit` | `>`, `>>`, `tee`, `sed -i`, `perl -i`, heredocs into a file outside `/dev` and the temp folders | the Edit or Write tool |
| `short-inline-scripts` | an inline script over 80 characters (`node -e`, `python -c`, `bash -c`, `perl -e`, `ruby -e`, `php -r`) | a script file with a comment saying what it does |
| `no-root-or-home` | a command, Grep or Glob aimed at `/` or `~` | a project path |
| `no-push-to-merged` | `git push` of a branch whose pull request is merged and none is open (asks `gh`, only on push) | a new issue and a new branch from main |
| `blocked-hosts` | a host from your config in a URL, `user@host`, a network command or WebFetch | another source |
| `blocked-content` | an edit whose new text matches a pattern from your config, in files matching its glob | the change without it |

Every rule is on. A block can't be approved in a prompt: when you want the command anyway, run it yourself with `!` in front, or switch the rule off.

**Config:** personal, never in the repository, both files optional:

| Scope | File |
| --- | --- |
| You, in every project | `$CLAUDE_CONFIG_DIR/house-rules.json`, or `~/.claude/house-rules.json` |
| You, in one project | `<project>/.claude/house-rules.local.json` |

```json
{
  "off": ["read-with-read"],
  "blockedHosts": [".invalid", "example.com"],
  "blockedContent": [
    { "glob": "**/*.test.ts", "pattern": "#[0-9a-fA-F]{6}\\b", "reason": "no colour values in tests" }
  ]
}
```

- `off`: rules switched off. The two files add up, so a project can switch rules off but not back on.
- `blockedHosts`: an entry starting with `.` blocks every host ending with it; any other entry blocks that host and its subdomains.
- `blockedContent`: a regular expression, the files it applies to (a glob relative to the project) and the reason shown with the block.
- Claude can't edit these files; the hook blocks that, so they say what you decided.

A broken config file is skipped with a warning, and anything the hook can't parse, or an error of its own, lets the call through. Why it works this way: [ADR 0004](docs/adr/0004-enforce-command-rules-with-hooks.md).

**Needs:** `node` (18 or later) on `PATH`; without it the hook fails and every call goes through. `gh` for `no-push-to-merged`. macOS or Linux.

**Installation:**
```
/plugin marketplace add adamchrabaszcz/claude-marketplace
/plugin install house-rules@adams-claude-marketplace
```

## Structure

```
claude-marketplace/
├── plugins/
│   ├── github-steward/           # GitHub repo setup and workflow (skills)
│   ├── work-order/               # Approve a change's scope once; plan-build (skills, builder agent)
│   ├── house-rules/              # Command rules enforced by a hook
│   │   ├── hooks/hooks.json
│   │   ├── scripts/              # The hook in Node, no dependencies
│   │   └── tests/                # node --test "plugins/house-rules/tests/*.test.mjs"
│   └── symfony-developer/        # Symfony 7.x development plugin
│       ├── .claude-plugin/
│       │   └── plugin.json
│       └── agents/
│           └── symfony-7-developer.md
└── README.md
```

## Contributing

Contributions are welcome; [`CONTRIBUTING.md`](CONTRIBUTING.md) has the workflow and how to add a plugin, and [`AGENTS.md`](AGENTS.md) the short version for coding agents. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems: [`SECURITY.md`](SECURITY.md), reported privately, not in issues.

## License

[MIT](LICENSE): use, copy, change and share the plugins, including in your own work, as long as the licence and copyright notice stay with them.
