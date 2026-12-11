// The PreToolUse hook: reads the tool call as JSON on stdin and exits 2 with the reasons on
// stderr when it breaks a rule (Claude Code hands them back to the agent), or 0 otherwise.
// It fails open: an error of its own, even one loading its modules, lets the call through
// with a warning, so a bug here can't block every command.

import { readFileSync, writeSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';

// Synchronous writes, so nothing is lost when the process ends.
const say = (text) => writeSync(2, `${text}\n`);

try {
  const { loadConfig } = await import('./config.mjs');
  const { check } = await import('./rules.mjs');
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const cwd = typeof input?.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const home = homedir();
  const { config, warnings } = loadConfig({ env: process.env, home, cwd });
  for (const warning of warnings) say(warning);
  const blocks = check(input, {
    cwd,
    home,
    tmpdir: process.env.TMPDIR || tmpdir(),
    projectDir: process.env.CLAUDE_PROJECT_DIR || cwd,
    config,
  });
  if (blocks.length) {
    say(blocks.join('\n'));
    process.exitCode = 2;
  }
} catch (err) {
  say(`house-rules: internal error, call allowed: ${err?.message ?? err}`);
  process.exitCode = 0;
}
