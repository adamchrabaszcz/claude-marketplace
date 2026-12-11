import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ParseError, allCommands, parse } from '../scripts/shell.mjs';

const names = (script) => script.commands.map((c) => c.name);
const values = (cmd) => cmd.args.map((w) => w.value);

test('words: quotes and escapes are removed, expansions kept as written', () => {
  const [cmd] = parse(`echo 'a; b' "c | $HOME" d\\;e $(pwd)`).commands;
  assert.deepEqual(values(cmd), ['a; b', 'c | $HOME', 'd;e', '$(pwd)']);
  assert.equal(cmd.args[1].dynamic, true);
  assert.equal(cmd.args[0].dynamic, false);
});

test('operators split units; a pipeline is one unit', () => {
  const s = parse('a && b || c; d & e\nf | g |& h');
  assert.deepEqual(names(s), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  assert.equal(s.units.length, 6);
  assert.equal(s.semicolons.length, 1);
  assert.deepEqual(s.pipelines.at(-1).map((c) => c.name), ['f', 'g', 'h']);
});

test('quoted and escaped separators are not operators', () => {
  const s = parse('gh pr create --title "a; b" --body "x | y" && find . -exec grep -l x {} \\;');
  assert.equal(s.semicolons.length, 0);
  assert.equal(s.units.length, 2);
});

test('a line ending in && or | continues on the next line', () => {
  const s = parse('# Update main\ngit checkout main &&\ngit pull\n');
  assert.equal(s.units.length, 2);
  assert.equal(s.units[0].op.value, '&&');
  assert.equal(s.units[1].line, 3);
  assert.equal(s.isCommentLine(1), true);
  assert.equal(parse('ls |\nhead').units.length, 1);
});

test('backslash-continued lines are one command', () => {
  const s = parse('npm run build \\\n  --verbose');
  assert.equal(s.units.length, 1);
  assert.deepEqual(values(s.commands[0]), ['run', 'build', '--verbose']);
});

test('heredoc bodies are skipped, quoted delimiters too, several on one line', () => {
  const s = parse("cat <<'EOF' > /tmp/a; cat <<-X\nbody; with | chars\nEOF\n\tx && y\n\tX\nnext");
  assert.deepEqual(names(s), ['cat', 'cat', 'next']);
  assert.equal(s.isBlankLine(3), false);
});

test('a heredoc inside $(…) in double quotes', () => {
  const s = parse(`git commit -m "$(cat <<'EOF'\nfeat: x\n\nbody; with | chars\nEOF\n)"`);
  assert.equal(s.units.length, 1);
  assert.equal(s.semicolons.length, 0);
  const inner = allCommands(s).map((c) => c.name);
  assert.deepEqual(inner, ['git', 'cat']);
  assert.equal(s.isBlankLine(3), false);
});

test('$(…), backticks and process substitution are parsed recursively', () => {
  const s = parse('echo $(cat a | head) `tail b` <(sed -n 1p c) $((1 + 2)) ${x:-y}');
  assert.deepEqual(allCommands(s).map((c) => c.name), ['echo', 'cat', 'head', 'tail', 'sed']);
});

test('redirects with fd numbers', () => {
  const [cmd] = parse('npm test 2>&1 >out.txt &>> log 2>/dev/null').commands;
  assert.deepEqual(
    cmd.redirects.map((r) => [r.fd, r.op, r.target.value]),
    [['2', '>&', '1'], [null, '>', 'out.txt'], [null, '&>>', 'log'], ['2', '>', '/dev/null']],
  );
  assert.deepEqual(values(cmd), ['test']);
});

test('comments run to the end of the line; # inside a word is not one', () => {
  const s = parse('echo a#b # c; d');
  assert.deepEqual(values(s.commands[0]), ['a#b']);
  assert.equal(s.semicolons.length, 0);
});

test('subshells and groups: their contents are commands; ; inside { } counts', () => {
  const s = parse('(cd sub && make) && { a; b; }');
  assert.deepEqual(names(s), ['cd', 'make', 'a', 'b']);
  assert.equal(s.semicolons.length, 2);
});

test('a multi-line loop is one unit', () => {
  const s = parse('for f in a b\ndo\n  echo "$f"\ndone');
  assert.equal(s.units.length, 1);
  assert.deepEqual(names(s), ['echo']);
  assert.equal(parse('for f in a b; do echo $f; done').semicolons.length, 2);
});

test('assignments and wrappers before the command name', () => {
  const [cmd] = parse('FOO=1 env BAR=2 sudo -E /usr/bin/cat x').commands;
  assert.equal(cmd.name, 'cat');
  assert.deepEqual(values(cmd), ['x']);
});

test('lines of commands are tracked', () => {
  const s = parse('a\n\n# c\nb &&\nc');
  assert.deepEqual(s.units.map((u) => u.line), [1, 4, 5]);
  assert.equal(s.isBlankLine(2), true);
  assert.equal(s.isCommentLine(3), true);
});

test('what it can not follow throws ParseError', () => {
  for (const bad of ["echo 'open", 'echo "open', 'echo $(open', 'echo `open', 'cat <<EOF\nno end', 'echo ${x']) {
    assert.throws(() => parse(bad), ParseError, bad);
  }
});
