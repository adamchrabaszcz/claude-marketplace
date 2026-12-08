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
  - A **builder** agent builds from a brief that stands on its own, on its branch in your checkout, on the model the plan picked (Opus for risky or cross-cutting work, Sonnet for contained, fully decided work). It never guesses; anything not in the brief comes back as a question.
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

## Structure

```
claude-marketplace/
├── plugins/
│   ├── github-steward/           # GitHub repo setup and workflow (skills)
│   ├── work-order/               # Approve a change's scope once; plan-build (skills, builder agent)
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
