import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeConfigs } from '../scripts/config.mjs';
import { SLUGS, check, hostBlocked } from '../scripts/rules.mjs';

// A made-up machine: none of these folders exist, so nothing depends on the real disk.
const CWD = '/work/project';
const HOME = '/home/someone';
const HOSTS = { blockedHosts: ['.ru', 'example.com'] };

function context({ config = {}, cwd = CWD, gh, gitBranch } = {}) {
  return {
    cwd,
    home: HOME,
    tmpdir: '/var/folders/zz/abc/T/',
    projectDir: cwd,
    config: mergeConfigs([config]),
    gh: gh ?? (() => assert.fail('gh runs only for git push')),
    gitBranch: gitBranch ?? (() => 'feat/topic'),
  };
}

function bash(command, options = {}) {
  return check({ tool_name: 'Bash', tool_input: { command }, cwd: options.cwd ?? CWD }, context(options));
}

function tool(tool_name, tool_input, options = {}) {
  return check({ tool_name, tool_input, cwd: CWD }, context(options));
}

const slugs = (blocks) => [...new Set(blocks.map((b) => /^house-rules \(([^)]+)\)/.exec(b)[1]))].sort();

const MUST_PASS = [
  'grep -rn foo src',
  'find . -name "*.md" -exec grep -l x {} \\;',
  'ls',
  'ls -la plugins',
  'rg x | head -5',
  'ls | head',
  '# Update main\ngit checkout main &&\ngit pull',
  '# Update main\ngit checkout main &&\ngit pull &&\n\n# Run the tests\nnpm test',
  "git commit -m \"$(cat <<'EOF'\nfeat: x\n\nbody; with | chars\nEOF\n)\"",
  'gh pr create --title "a; b" --body "x | y"',
  'echo hi > /dev/null',
  'npm test 2>&1',
  'echo done >&2',
  'cat <<EOF > /tmp/x.txt\nhello\nEOF',
  'echo x > $TMPDIR/x',
  'echo x > "${TMPDIR}/x"',
  'echo x > /private/tmp/claude-501/x/scratch.js',
  'echo x > /var/folders/zz/abc/T/y.txt',
  'echo x > "$OUT"',
  'node --test "plugins/house-rules/tests/*.test.mjs"',
  'node scripts/check.mjs',
  'node -e "console.log(1)"',
  'cd /some/other/repo',
  'cd ..',
  'cd',
  'curl https://example.org',
  'tail -f logs/app.log',
  'tail -F logs/app.log',
  'cat /dev/null',
  'cat',
  'cat -',
  "sed 's/a/b/'",
  'head -n 5',
  'git status',
  'npm run dev &',
  'for f in a b\ndo\n  echo "$f"\ndone',
  'cut -d / -f1',
  "cut -d '/' -f2",
  "awk -F / '{print $1}'",
  'tr / _',
  'echo "/"',
  "printf '%s\\n' /",
];

for (const command of MUST_PASS) {
  test(`passes: ${JSON.stringify(command)}`, () => {
    assert.deepEqual(bash(command, { config: HOSTS }), []);
  });
}

const MUST_BLOCK = [
  [`cd ${CWD}; cat a b`, ['no-cd-here', 'read-with-read', 'readable-chains']],
  [`cd ${CWD}/sub && npm test`, ['no-cd-here', 'readable-chains']],
  ['cd sub', ['no-cd-here']],
  ['cd .', ['no-cd-here']],
  ['pushd src', ['no-cd-here']],
  ['a && b', ['readable-chains']],
  ['git checkout main &&\ngit pull', ['readable-chains']],
  ['# Update\ngit checkout main\ngit pull', ['readable-chains']],
  ['# Update\na &&\nb &&\n\nc', ['readable-chains']],
  ['ls; ls', ['readable-chains']],
  ['echo a;', ['readable-chains']],
  ['for f in a b; do echo $f; done', ['readable-chains']],
  ['{ a; }', ['readable-chains']],
  ['a & b', ['readable-chains']],
  ['git log | head', ['no-pipes-around-tools']],
  ['gh api x | jq .y', ['no-pipes-around-tools']],
  ['npm test | tail -20', ['no-pipes-around-tools']],
  ['echo x | npx prettier --stdin-filepath a.ts', ['no-pipes-around-tools']],
  ['cat README.md', ['read-with-read']],
  ['head -n 5 a.txt', ['read-with-read']],
  ['tail -20 log.txt', ['read-with-read']],
  ['less notes.md', ['read-with-read']],
  ['more notes.md', ['read-with-read']],
  ["sed -n '1,5p' a", ['read-with-read']],
  ['echo "$(cat package.json)"', ['read-with-read']],
  ["sed -i 's/a/b/' f", ['write-with-edit']],
  ["sed -i '' 's/a/b/' f", ['write-with-edit']],
  ["sed --in-place 's/a/b/' f", ['write-with-edit']],
  ["perl -pi -e 's/a/b/' f", ['write-with-edit']],
  ['echo x > src/a.ts', ['write-with-edit']],
  ['echo x >> notes.md', ['write-with-edit']],
  ['echo x >| notes.md', ['write-with-edit']],
  ['npm test &> out.log', ['write-with-edit']],
  ['npm test 2> err.log', ['write-with-edit']],
  ['echo x > ~/notes.md', ['write-with-edit']],
  ['tee out.txt', ['write-with-edit']],
  ['cat > f <<EOF\nhello\nEOF', ['write-with-edit']],
  [`node -e "${'x'.repeat(90)}"`, ['short-inline-scripts']],
  [`node --eval '${'x'.repeat(81)}'`, ['short-inline-scripts']],
  [`python3 -c "${'print(1); '.repeat(10)}"`, ['short-inline-scripts']],
  [`bash -lc '${'echo hi && '.repeat(10)}'`, ['short-inline-scripts']],
  [`perl -ne '${'y'.repeat(81)}'`, ['short-inline-scripts']],
  [`ruby -e '${'y'.repeat(81)}'`, ['short-inline-scripts']],
  [`php -r '${'y'.repeat(81)}'`, ['short-inline-scripts']],
  ['find / -name x', ['no-root-or-home']],
  ['grep -r x ~', ['no-root-or-home']],
  ['vitest --root /', ['no-root-or-home']],
  ['ls ~', ['no-root-or-home']],
  ['cd ~', ['no-root-or-home']],
  ['du -sh "$HOME"', ['no-root-or-home']],
  ['rg x ${HOME}', ['no-root-or-home']],
  ['echo $(find / -name x)', ['no-root-or-home']],
];

for (const [command, expected] of MUST_BLOCK) {
  test(`blocks: ${JSON.stringify(command)} -> ${expected.join(', ')}`, () => {
    const blocks = bash(command, { config: HOSTS });
    assert.deepEqual(slugs(blocks), expected);
    for (const b of blocks) {
      assert.match(b, /^house-rules \([a-z-]+\): .+\. Instead: .+\.$/s);
      assert.doesNotMatch(b, /\boff\b|switch/i, 'never says how to switch a rule off');
    }
  });
}

test('a command line can not be parsed: the call passes', () => {
  assert.deepEqual(bash("cat 'unterminated"), []);
});

test('the message lists every broken rule', () => {
  const blocks = bash(`cd ${CWD}; cat a b`);
  assert.equal(blocks.length, 3);
});

// ---- blocked hosts ----

test('blocked hosts: suffix entries and host entries', () => {
  assert.equal(hostBlocked('a.ru', ['.ru']), '.ru');
  assert.equal(hostBlocked('X.Y.RU:8080', ['.ru']), '.ru');
  assert.equal(hostBlocked('ru', ['.ru']), null);
  assert.equal(hostBlocked('example.com', ['example.com']), 'example.com');
  assert.equal(hostBlocked('api.example.com', ['example.com']), 'example.com');
  assert.equal(hostBlocked('notexample.com', ['example.com']), null);
  assert.equal(hostBlocked('example.org', ['example.com']), null);
});

const HOST_BLOCKS = [
  'curl https://mirror.example.ru/file.tar.gz',
  'curl "HTTPS://API.EXAMPLE.COM:443/x"',
  'wget example.ru/file',
  'curl -o out.txt sub.example.com',
  'ssh deploy@box.example.ru',
  'ssh box.example.com',
  'scp a.txt deploy@box.example.ru:/srv/',
  'rsync -a dist/ box.example.com:/srv/',
  'git clone git@code.example.ru:team/repo.git',
  'git remote add up code.example.com:team/repo.git',
  'ping example.com',
  'echo "see https://docs.example.com/x"',
  'npm config set registry https://registry.example.ru/',
];

for (const command of HOST_BLOCKS) {
  test(`blocked host: ${JSON.stringify(command)}`, () => {
    const blocks = bash(command, { config: HOSTS });
    assert.deepEqual(slugs(blocks), ['blocked-hosts']);
    assert.match(blocks[0], /blocked host in your house-rules config/);
  });
}

const HOST_PASSES = ['cat config.ru', 'ls x.ru', 'curl https://example.org', 'ssh box.example.org', 'scp x.ru /tmp/y', 'git push origin main.ru'];

for (const command of HOST_PASSES) {
  test(`not a blocked host: ${JSON.stringify(command)}`, () => {
    const blocks = bash(command, {
      config: HOSTS,
      gh: () => [],
      gitBranch: () => 'feat/topic',
    });
    assert.ok(!slugs(blocks).includes('blocked-hosts'), blocks.join('\n'));
  });
}

test('cat config.ru is blocked only by read-with-read', () => {
  assert.deepEqual(slugs(bash('cat config.ru', { config: HOSTS })), ['read-with-read']);
});

test('no blocked hosts without config', () => {
  assert.deepEqual(bash('curl https://mirror.example.ru/x'), []);
});

test('WebFetch to a blocked host', () => {
  const blocks = tool('WebFetch', { url: 'https://news.example.ru/a', prompt: 'x' }, { config: HOSTS });
  assert.deepEqual(slugs(blocks), ['blocked-hosts']);
  assert.match(blocks[0], /news\.example\.ru/);
  assert.deepEqual(tool('WebFetch', { url: 'https://example.org/a', prompt: 'x' }, { config: HOSTS }), []);
  assert.deepEqual(tool('WebFetch', { url: 'not a url', prompt: 'x' }, { config: HOSTS }), []);
});

// ---- Grep and Glob ----

test('Grep and Glob aimed at / or home are blocked', () => {
  for (const path of ['/', '~', '~/', HOME, `${HOME}/`]) {
    assert.deepEqual(slugs(tool('Grep', { pattern: 'x', path })), ['no-root-or-home'], path);
    assert.deepEqual(slugs(tool('Glob', { pattern: '**/*.md', path })), ['no-root-or-home'], path);
  }
  assert.deepEqual(tool('Grep', { pattern: 'x', path: 'src' }), []);
  assert.deepEqual(tool('Grep', { pattern: 'x' }), []);
  assert.deepEqual(tool('Glob', { pattern: '**/*.md', path: `${HOME}/project` }), []);
});

// ---- git push ----

function push(command, states, branch = 'feat/topic') {
  const calls = [];
  const blocks = bash(command, {
    gh: (b, cwd) => {
      calls.push([b, cwd]);
      return typeof states === 'function' ? states(b) : states;
    },
    gitBranch: () => branch,
  });
  return { blocks, calls };
}

test('git push to a branch with only a merged pull request is blocked', () => {
  const { blocks, calls } = push('git push', ['MERGED']);
  assert.deepEqual(slugs(blocks), ['no-push-to-merged']);
  assert.match(blocks[0], /feat\/topic/);
  assert.deepEqual(calls, [['feat/topic', CWD]]);
});

test('git push: the branch comes from the refspec, past -u', () => {
  const { blocks, calls } = push('git push -u origin fix/old:fix/old', ['CLOSED', 'MERGED']);
  assert.deepEqual(slugs(blocks), ['no-push-to-merged']);
  assert.equal(calls[0][0], 'fix/old');
  assert.equal(push('git push --set-upstream origin +fix/old', ['MERGED']).calls[0][0], 'fix/old');
  assert.equal(push('git -C ../other push', ['MERGED']).calls[0][1], '/work/other');
});

test('git push passes: an open PR, no PRs, gh missing, detached HEAD, deletes', () => {
  assert.deepEqual(push('git push', ['MERGED', 'OPEN']).blocks, []);
  assert.deepEqual(push('git push', []).blocks, []);
  assert.deepEqual(push('git push', null).blocks, []);
  assert.deepEqual(push('git push', ['MERGED'], null).calls, []);
  assert.deepEqual(push('git push origin :old', ['MERGED']).calls, []);
  assert.deepEqual(push('git push --delete origin old', ['MERGED']).calls, []);
  assert.deepEqual(push('git push --tags', ['MERGED']).calls, []);
});

test('gh runs only for git push', () => {
  for (const command of ['git status', 'git pull', 'gh pr list', 'echo git push']) {
    assert.deepEqual(bash(command), [], command);
  }
});

// ---- Edit, Write, MultiEdit, NotebookEdit ----

const CONTENT = {
  blockedContent: [{ glob: '**/*.test.ts', pattern: '#[0-9a-fA-F]{6}\\b', reason: 'no colour values in tests' }],
};

test('a Write matching blockedContent is blocked', () => {
  const blocks = tool('Write', { file_path: `${CWD}/src/ui/button.test.ts`, content: 'expect(c).toBe("#ff00aa")' }, { config: CONTENT });
  assert.deepEqual(slugs(blocks), ['blocked-content']);
  assert.match(blocks[0], /no colour values in tests/);
  assert.match(blocks[0], /\*\*\/\*\.test\.ts/);
});

test('blockedContent covers Edit, MultiEdit and NotebookEdit, and only matching files', () => {
  const hex = 'color: "#abcdef"';
  assert.deepEqual(slugs(tool('Edit', { file_path: 'a.test.ts', old_string: 'x', new_string: hex }, { config: CONTENT })), ['blocked-content']);
  assert.deepEqual(
    slugs(tool('MultiEdit', { file_path: 'a.test.ts', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: hex }] }, { config: CONTENT })),
    ['blocked-content'],
  );
  assert.deepEqual(slugs(tool('NotebookEdit', { notebook_path: 'n.test.ts', new_source: hex }, { config: CONTENT })), ['blocked-content']);
  assert.deepEqual(tool('Write', { file_path: `${CWD}/src/button.ts`, content: hex }, { config: CONTENT }), []);
  assert.deepEqual(tool('Write', { file_path: `${CWD}/a.test.ts`, content: 'no colours' }, { config: CONTENT }), []);
});

test('the house-rules config files are always protected', () => {
  for (const file_path of [`${HOME}/.claude/house-rules.json`, `${CWD}/.claude/house-rules.local.json`]) {
    const blocks = tool('Edit', { file_path, old_string: 'a', new_string: 'b' }, { config: { off: [...SLUGS] } });
    assert.deepEqual(slugs(blocks), ['config']);
    assert.match(blocks[0], /the user edits house-rules config by hand/);
  }
  assert.deepEqual(slugs(tool('Write', { file_path: 'house-rules.json', content: '{}' })), ['config']);
  assert.deepEqual(tool('Write', { file_path: 'house-rules.md', content: '' }), []);
});

// ---- each rule switched off ----

const OFF_CASES = {
  'no-cd-here': () => bash('cd sub', { config: { off: ['no-cd-here'] } }),
  'readable-chains': () => bash('a && b', { config: { off: ['readable-chains'] } }),
  'no-pipes-around-tools': () => bash('git log | head', { config: { off: ['no-pipes-around-tools'] } }),
  'read-with-read': () => bash('cat README.md', { config: { off: ['read-with-read'] } }),
  'write-with-edit': () => bash('echo x > src/a.ts', { config: { off: ['write-with-edit'] } }),
  'short-inline-scripts': () => bash(`node -e "${'x'.repeat(90)}"`, { config: { off: ['short-inline-scripts'] } }),
  'no-root-or-home': () => bash('find / -name x', { config: { off: ['no-root-or-home'] } }),
  'no-push-to-merged': () => bash('git push', { config: { off: ['no-push-to-merged'] }, gh: () => ['MERGED'] }),
  'blocked-hosts': () => bash('curl https://a.example.ru', { config: { ...HOSTS, off: ['blocked-hosts'] } }),
  'blocked-content': () => tool('Write', { file_path: 'a.test.ts', content: '#abcdef' }, { config: { ...CONTENT, off: ['blocked-content'] } }),
};

for (const slug of SLUGS) {
  test(`${slug} can be switched off`, () => {
    assert.deepEqual(OFF_CASES[slug](), []);
  });
}

test('an unknown slug in off is ignored', () => {
  assert.deepEqual(slugs(bash('cat README.md', { config: { off: ['no-such-rule'] } })), ['read-with-read']);
});
