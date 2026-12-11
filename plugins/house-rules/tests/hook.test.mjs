// End to end: the hook script run as Claude Code runs it, with the tool call on stdin.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const SCRIPT = fileURLToPath(new URL('../scripts/house-rules.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'house-rules-hook-'));
after(() => rmSync(root, { recursive: true, force: true }));

// Config folders of its own, so the real account config never leaks in.
const account = join(root, 'account');
const project = join(root, 'project');
mkdirSync(account, { recursive: true });
mkdirSync(join(project, '.claude'), { recursive: true });

function run(stdin, env = {}) {
  return spawnSync(process.execPath, [SCRIPT], {
    input: typeof stdin === 'string' ? stdin : JSON.stringify(stdin),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_CONFIG_DIR: account, CLAUDE_PROJECT_DIR: project, ...env },
  });
}

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command }, cwd: project });

test('a blocked call: exit 2 and the reasons on stderr', () => {
  const r = run(bash(`cd ${project}; cat a b`));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /house-rules \(no-cd-here\)/);
  assert.match(r.stderr, /house-rules \(readable-chains\)/);
  assert.match(r.stderr, /house-rules \(read-with-read\)/);
  assert.equal(r.stdout, '');
});

test('an allowed call: exit 0 and nothing printed', () => {
  const r = run(bash('ls -la plugins'));
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, '');
});

test('malformed stdin: exit 0 with the warning', () => {
  const r = run('{ not json');
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^house-rules: internal error, call allowed: /);
});

test('another tool: passes', () => {
  assert.equal(run({ tool_name: 'Read', tool_input: { file_path: 'x' }, cwd: project }).status, 0);
});

test('config is read: blocked hosts and rules off', () => {
  writeFileSync(join(account, 'house-rules.json'), JSON.stringify({ blockedHosts: ['.ru'], off: ['read-with-read'] }));
  try {
    const blocked = run({ tool_name: 'WebFetch', tool_input: { url: 'https://a.example.ru/x', prompt: 'x' }, cwd: project });
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /house-rules \(blocked-hosts\)/);
    assert.equal(run(bash('cat README.md')).status, 0);
  } finally {
    rmSync(join(account, 'house-rules.json'));
  }
});

test('a broken config file: a warning, and the call goes on', () => {
  const file = join(project, '.claude', 'house-rules.local.json');
  writeFileSync(file, '{ broken');
  try {
    const r = run(bash('ls'));
    assert.equal(r.status, 0);
    assert.match(r.stderr, /is not valid JSON, ignored/);
  } finally {
    rmSync(file);
  }
});
