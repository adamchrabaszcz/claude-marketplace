import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { configPaths, loadConfig, mergeConfigs } from '../scripts/config.mjs';
import { globToRegExp, matchesGlob } from '../scripts/glob.mjs';

const root = mkdtempSync(join(tmpdir(), 'house-rules-config-'));
after(() => rmSync(root, { recursive: true, force: true }));

function folders(name) {
  const account = join(root, name, 'account');
  const project = join(root, name, 'project');
  mkdirSync(account, { recursive: true });
  mkdirSync(join(project, '.claude'), { recursive: true });
  return { account, project, env: { CLAUDE_CONFIG_DIR: account, CLAUDE_PROJECT_DIR: project } };
}

test('config paths: env first, then ~/.claude and <cwd>/.claude', () => {
  assert.deepEqual(configPaths({ env: { CLAUDE_CONFIG_DIR: '/c', CLAUDE_PROJECT_DIR: '/p' }, home: '/h', cwd: '/w' }), [
    '/c/house-rules.json',
    '/p/.claude/house-rules.local.json',
  ]);
  assert.deepEqual(configPaths({ env: {}, home: '/h', cwd: '/w' }), ['/h/.claude/house-rules.json', '/w/.claude/house-rules.local.json']);
});

test('missing files give the defaults', () => {
  const { env } = folders('missing');
  const { config, warnings } = loadConfig({ env, home: root, cwd: root });
  assert.deepEqual([...config.off], []);
  assert.deepEqual(config.blockedHosts, []);
  assert.deepEqual(config.blockedContent, []);
  assert.deepEqual(warnings, []);
});

test('account and project merge as a union', () => {
  const { account, project, env } = folders('merge');
  writeFileSync(join(account, 'house-rules.json'), JSON.stringify({ off: ['read-with-read'], blockedHosts: ['.ru'] }));
  writeFileSync(
    join(project, '.claude', 'house-rules.local.json'),
    JSON.stringify({
      off: ['no-cd-here'],
      blockedHosts: ['Example.com', '.ru'],
      blockedContent: [{ glob: '**/*.test.ts', pattern: '#[0-9a-f]{6}', reason: 'no colour values in tests' }],
    }),
  );
  const { config, warnings } = loadConfig({ env, home: root, cwd: root });
  assert.deepEqual([...config.off].sort(), ['no-cd-here', 'read-with-read']);
  assert.deepEqual(config.blockedHosts, ['.ru', 'example.com']);
  assert.equal(config.blockedContent.length, 1);
  assert.deepEqual(warnings, []);
});

test('bad JSON: one warning, that file ignored, the other still read', () => {
  const { account, project, env } = folders('bad');
  writeFileSync(join(account, 'house-rules.json'), '{ not json');
  writeFileSync(join(project, '.claude', 'house-rules.local.json'), JSON.stringify({ off: ['no-cd-here'] }));
  const { config, warnings } = loadConfig({ env, home: root, cwd: root });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^house-rules: .*house-rules\.json is not valid JSON, ignored/);
  assert.deepEqual([...config.off], ['no-cd-here']);
});

test('an invalid regular expression: a warning and the entry ignored', () => {
  const warnings = [];
  const config = mergeConfigs(
    [{ blockedContent: [{ glob: '*.ts', pattern: '(', reason: 'x' }, { glob: '*.ts', pattern: 'ok' }, { glob: 1 }] }],
    warnings,
  );
  assert.equal(warnings.length, 1);
  assert.equal(config.blockedContent.length, 1);
  assert.equal(config.blockedContent[0].reason, 'blocked content');
});

test('odd shapes are tolerated', () => {
  assert.deepEqual(mergeConfigs([null, [], 'x', { off: 'read-with-read', blockedHosts: [1, 'a.example'] }]).blockedHosts, ['a.example']);
});

test('glob: ** any depth including none, * within a segment, ?, {a,b}', () => {
  assert.ok(matchesGlob('a.test.ts', '**/*.test.ts'));
  assert.ok(matchesGlob('src/ui/a.test.ts', '**/*.test.ts'));
  assert.ok(!matchesGlob('src/a.ts', '**/*.test.ts'));
  assert.ok(matchesGlob('src/a.ts', 'src/*.ts'));
  assert.ok(!matchesGlob('src/ui/a.ts', 'src/*.ts'));
  assert.ok(matchesGlob('src/ui/a.ts', 'src/**'));
  assert.ok(matchesGlob('src/a/b/c.ts', 'src/**/c.ts'));
  assert.ok(matchesGlob('src/c.ts', 'src/**/c.ts'));
  assert.ok(matchesGlob('a1.md', 'a?.md'));
  assert.ok(!matchesGlob('a12.md', 'a?.md'));
  assert.ok(matchesGlob('x.tsx', '*.{ts,tsx}'));
  assert.ok(!matchesGlob('x.js', '*.{ts,tsx}'));
  assert.ok(matchesGlob('a+b(1).md', 'a+b(1).md'));
  assert.ok(matchesGlob('{x', '{x'));
  assert.equal(globToRegExp('a.b').test('aXb'), false);
});
