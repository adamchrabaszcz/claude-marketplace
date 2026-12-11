// The rules. check() takes the hook's input and a context (cwd, home, temp folder, project
// folder, config, and the git and gh calls, injectable for tests) and returns one message
// per broken rule: `house-rules (<slug>): <what's wrong>. Instead: <the fix>.`

import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { ParseError, allCommands, parse } from './shell.mjs';

export const SLUGS = [
  'no-cd-here',
  'readable-chains',
  'no-pipes-around-tools',
  'read-with-read',
  'write-with-edit',
  'short-inline-scripts',
  'no-root-or-home',
  'no-push-to-merged',
  'blocked-hosts',
  'blocked-content',
];

const CONFIG_FILES = new Set(['house-rules.json', 'house-rules.local.json']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const PIPE_TOOLS = new Set(['npm', 'npx', 'git', 'gh']);
const READERS = new Set(['cat', 'head', 'tail', 'less', 'more']);
const ROOT_OR_HOME = new Set(['/', '~', '~/', '$HOME', '${HOME}', '$HOME/', '${HOME}/']);
const SEPARATOR_OPTIONS = new Set(['-d', '-F', '--delimiter', '--field-separator', '-t']);
// Commands whose arguments are text to print or translate, never a place to look.
const TEXT_COMMANDS = new Set(['tr', 'echo', 'printf']);
const WRITE_REDIRECTS = new Set(['>', '>>', '>|', '&>', '&>>', '>&']);
const INLINE_LIMIT = 80;

export function check(input, context) {
  const ctx = withDefaults(context);
  const tool = input?.tool_name;
  const ti = input?.tool_input ?? {};
  const blocks = [];
  const on = (slug) => !ctx.config.off.has(slug);
  const block = (slug, what, fix) => blocks.push(`house-rules (${slug}): ${what}. Instead: ${fix}.`);

  if (tool === 'Bash' && typeof ti.command === 'string') checkBash(ti.command, ctx, on, block);
  if (EDIT_TOOLS.has(tool)) checkEdit(tool, ti, ctx, on, block);
  if (tool === 'WebFetch' && on('blocked-hosts') && typeof ti.url === 'string') {
    let host = null;
    try {
      host = new URL(ti.url).hostname;
    } catch {
      host = null;
    }
    const entry = host && hostBlocked(host, ctx.config.blockedHosts);
    if (entry) blockHost(block, host, entry);
  }
  if ((tool === 'Grep' || tool === 'Glob') && on('no-root-or-home') && typeof ti.path === 'string') {
    const p = ti.path;
    const home = ctx.home.replace(/\/+$/, '');
    if (ROOT_OR_HOME.has(p) || p === home || p === `${home}/`) {
      block('no-root-or-home', `${tool} searches \`${p}\`, the whole disk or the home folder`, 'give it a project path');
    }
  }
  return [...new Set(blocks)];
}

function withDefaults(context) {
  const cwd = context.cwd || process.cwd();
  return {
    cwd,
    home: context.home || '/',
    tmpdir: context.tmpdir || '',
    projectDir: context.projectDir || cwd,
    config: context.config || { off: new Set(), blockedHosts: [], blockedContent: [] },
    gh: context.gh || ghPrStates,
    gitBranch: context.gitBranch || currentBranch,
  };
}

// ---- Bash ----

function checkBash(command, ctx, on, block) {
  let script;
  try {
    script = parse(command);
  } catch (err) {
    if (err instanceof ParseError) return; // can't follow it: let it through rather than guess
    throw err;
  }
  const top = script.commands;
  const every = allCommands(script);

  if (on('no-cd-here')) noCdHere(top, ctx, block);
  if (on('readable-chains')) readableChains(script, block);
  if (on('no-pipes-around-tools')) noPipesAroundTools(script, block);
  for (const cmd of every) {
    if (on('read-with-read')) readWithRead(cmd, block);
    if (on('write-with-edit')) writeWithEdit(cmd, ctx, block);
    if (on('short-inline-scripts')) shortInlineScripts(cmd, block);
    if (on('no-root-or-home')) noRootOrHome(cmd, block);
  }
  if (on('blocked-hosts') && ctx.config.blockedHosts.length) blockedHostsInBash(command, every, ctx, block);
  if (on('no-push-to-merged')) for (const cmd of top) noPushToMerged(cmd, ctx, block);
}

function show(cmd) {
  const text = cmd.words.map((w) => w.raw).join(' ').replace(/\s+/g, ' ');
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

// Options are words starting with "-" (a lone "-" means stdin, not an option).
function isOption(word) {
  return word.value.startsWith('-') && word.value !== '-';
}

function noCdHere(commands, ctx, block) {
  for (const cmd of commands) {
    if (cmd.name !== 'cd' && cmd.name !== 'pushd') continue;
    const target = cmd.args.find((w) => !isOption(w));
    if (!target || target.value === '-' || target.dynamic) continue;
    const here = realish(ctx.cwd);
    const there = realish(resolve(ctx.cwd, expandHome(target.value, ctx.home)));
    if (there === here || there.startsWith(here.endsWith(sep) ? here : here + sep)) {
      block(
        'no-cd-here',
        `\`${show(cmd)}\` moves into the folder you're in or below it`,
        'run the command bare from where you are and give paths as arguments',
      );
    }
  }
}

function readableChains(script, block) {
  const problems = [];
  if (script.semicolons.length) problems.push('`;` separates commands');
  const units = script.units;
  if (units.length > 1) {
    let laidOut = true;
    let commented = true;
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (i < units.length - 1) {
        const op = unit.op;
        const next = units[i + 1];
        if (!op || (op.value !== '&&' && op.value !== '||') || next.line <= op.line) laidOut = false;
      }
      const groupStart = i === 0 || blankBetween(script, units[i - 1], unit);
      if (groupStart && !script.isCommentLine(unit.line - 1)) commented = false;
    }
    if (!laidOut) problems.push(`its ${units.length} commands aren't one per line, each line but the last ending with && or ||`);
    if (!commented) problems.push("a group of commands has no `# what it's for` comment line directly above it");
  }
  if (problems.length) {
    block(
      'readable-chains',
      `this command line breaks the layout: ${problems.join('; ')}`,
      "put each command on its own line, end every line but the last with && (or ||), put a `# what it's for` comment line above each group and a blank line between groups, never `;`, like: `# Update main` / `git checkout main &&` / `git pull`",
    );
  }
}

function blankBetween(script, prev, unit) {
  const from = (prev.op ? prev.op.line : prev.line) + 1;
  for (let line = from; line < unit.line; line++) if (script.isBlankLine(line)) return true;
  return false;
}

function noPipesAroundTools(script, block) {
  for (const pipeline of script.pipelines) {
    if (pipeline.length < 2) continue;
    const tool = pipeline.find((cmd) => PIPE_TOOLS.has(cmd.name));
    if (!tool) continue;
    block(
      'no-pipes-around-tools',
      `\`${pipeline.map(show).join(' | ')}\` pipes ${tool.name} through another command`,
      `use ${tool.name}'s own flags (\`--jq\`, \`-n\`, \`--format\`, \`--json\` ...) and run it bare`,
    );
  }
}

function readWithRead(cmd, block) {
  let files = [];
  if (READERS.has(cmd.name)) {
    files = readerFiles(cmd);
  } else if (cmd.name === 'sed' && sedFlags(cmd).quiet && !sedFlags(cmd).inPlace) {
    files = sedFiles(cmd);
  } else {
    return;
  }
  files = files.filter((w) => !w.procsub && w.value !== '-' && !w.value.startsWith('/dev/'));
  if (!files.length) return;
  block(
    'read-with-read',
    `\`${show(cmd)}\` reads a file through the shell`,
    'use the Read tool (with offset and limit for a part of the file)',
  );
}

function readerFiles(cmd) {
  const valueOptions = cmd.name === 'head' || cmd.name === 'tail' ? new Set(['-n', '-c', '-s', '-b', '--pid', '--sleep-interval']) : new Set();
  const files = [];
  let options = true;
  for (let i = 0; i < cmd.args.length; i++) {
    const w = cmd.args[i];
    if (options && w.value === '--') {
      options = false;
      continue;
    }
    if (options && isOption(w)) {
      if (cmd.name === 'tail' && (w.value === '--follow' || w.value.startsWith('--follow=') || /^-[a-zA-Z]*[fF]/.test(w.value))) return [];
      if (valueOptions.has(w.value)) i++;
      continue;
    }
    if (options && cmd.name !== 'cat' && /^\+/.test(w.value)) continue; // tail +5, less +F
    files.push(w);
  }
  return files;
}

function sedFlags(cmd) {
  let quiet = false;
  let inPlace = false;
  for (const w of cmd.args) {
    const v = w.value;
    if (v === '--quiet' || v === '--silent') quiet = true;
    else if (v.startsWith('--in-place')) inPlace = true;
    else if (/^-[a-zA-Z]/.test(v)) {
      // A cluster like -nE: -i ends it (the rest is a backup suffix), so do -e, -f and -l
      // (the rest is their value).
      for (const letter of v.slice(1)) {
        if (letter === 'i') {
          inPlace = true;
          break;
        }
        if (letter === 'n') quiet = true;
        if (letter === 'e' || letter === 'f' || letter === 'l') break;
      }
    }
  }
  return { quiet, inPlace };
}

// sed's file operands: everything after the script (the first operand, unless -e or -f gave it).
function sedFiles(cmd) {
  const files = [];
  let scriptGiven = false;
  let scriptTaken = false;
  let options = true;
  const args = cmd.args;
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    const v = w.value;
    if (options && v === '--') {
      options = false;
      continue;
    }
    if (options && isOption(w)) {
      if (v === '--expression' || v === '--file') {
        scriptGiven = true;
        i++;
      } else if (v.startsWith('--expression=') || v.startsWith('--file=')) {
        scriptGiven = true;
      } else if (!v.startsWith('--')) {
        const letters = v.slice(1);
        if (letters.startsWith('i')) {
          // BSD sed: -i takes the backup suffix as the next word, often ''.
          if (letters === 'i' && args[i + 1] && (args[i + 1].value === '' || args[i + 1].value.startsWith('.'))) i++;
          continue;
        }
        if (/[ef]$/.test(letters)) {
          scriptGiven = true;
          i++;
        } else if (/l$/.test(letters)) {
          i++;
        }
      }
      continue;
    }
    if (!scriptGiven && !scriptTaken) {
      scriptTaken = true;
      continue;
    }
    files.push(w);
  }
  return files;
}

function writeWithEdit(cmd, ctx, block) {
  const targets = [];
  for (const r of cmd.redirects) {
    if (!WRITE_REDIRECTS.has(r.op)) continue;
    if ((r.op === '>&' || r.op === '<&') && /^(\d+-?|-)$/.test(r.target.value)) continue; // fd duplication
    targets.push({ word: r.target, how: `\`${r.fd ?? ''}${r.op} ${r.target.raw}\`` });
  }
  if (cmd.name === 'tee') {
    for (const w of cmd.args) if (!isOption(w)) targets.push({ word: w, how: `\`tee ${w.raw}\`` });
  }
  if (cmd.name === 'sed' && sedFlags(cmd).inPlace) {
    for (const w of sedFiles(cmd)) targets.push({ word: w, how: `\`sed -i\` on ${w.raw}` });
  }
  if (cmd.name === 'perl' && cmd.args.some((w) => /^-[a-zA-Z]*i/.test(w.value) && !w.value.startsWith('--'))) {
    for (const w of perlFiles(cmd)) targets.push({ word: w, how: `\`perl -i\` on ${w.raw}` });
  }
  for (const { word, how } of targets) {
    if (writable(word, ctx)) continue;
    block(
      'write-with-edit',
      `${how} writes a file through the shell`,
      'use the Edit or Write tool (writes to /dev/null and temp folders are fine)',
    );
  }
}

function perlFiles(cmd) {
  const files = [];
  let scriptGiven = false;
  const args = cmd.args;
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (isOption(w) && !w.value.startsWith('--')) {
      if (/[eE]$/.test(w.value)) {
        scriptGiven = true;
        i++;
      }
      continue;
    }
    if (isOption(w)) continue;
    if (!scriptGiven) {
      scriptGiven = true; // a program file
      continue;
    }
    files.push(w);
  }
  return files;
}

// Whether the shell may write to this target: /dev, temp folders, or something it can't resolve.
function writable(word, ctx) {
  const v = word.value;
  if (/^(\$TMPDIR|\$\{TMPDIR\})(\/|$)/.test(v)) return true;
  if (word.dynamic || word.procsub) return true;
  const path = resolve(ctx.cwd, expandHome(v, ctx.home));
  if (path === '/dev/null' || path.startsWith('/dev/')) return true;
  const temps = ['/tmp/', '/private/tmp/', '/var/folders/', '/private/var/folders/'];
  if (ctx.tmpdir) temps.push(resolve(ctx.tmpdir) + '/');
  return temps.some((t) => path.startsWith(t));
}

function shortInlineScripts(cmd, block) {
  const script = inlineScript(cmd);
  if (!script || script.word.value.length <= INLINE_LIMIT) return;
  block(
    'short-inline-scripts',
    `\`${cmd.name} ${script.flag}\` runs an inline script of ${script.word.value.length} characters (over ${INLINE_LIMIT})`,
    'write it to a script file in the scratchpad or temp folder, starting with a comment saying what it does, and run that file',
  );
}

function inlineScript(cmd) {
  const name = cmd.name ?? '';
  const args = cmd.args;
  for (let i = 0; i < args.length; i++) {
    const v = args[i].value;
    const next = args[i + 1];
    if (name === 'node') {
      if (['-e', '--eval', '-p', '--print'].includes(v) && next) return { flag: v, word: next };
      const eq = /^(--eval|--print)=/.exec(v);
      if (eq) return { flag: eq[1], word: { value: v.slice(eq[0].length) } };
    } else if (/^python[0-9.]*$/.test(name)) {
      if (/^-[a-zA-Z]*c$/.test(v) && next) return { flag: '-c', word: next };
    } else if (['bash', 'sh', 'zsh'].includes(name)) {
      if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(v) && next) return { flag: '-c', word: next };
    } else if (name === 'perl' || name === 'ruby') {
      if (/^-[a-zA-Z]*[eE]$/.test(v) && next) return { flag: v, word: next };
    } else if (name === 'php') {
      if (v === '-r' && next) return { flag: '-r', word: next };
    }
  }
  return null;
}

function noRootOrHome(cmd, block) {
  if (TEXT_COMMANDS.has(cmd.name)) return;
  // `/` given as a separator (cut -d /, awk -F /, sort -t /) is text, not a place.
  const hit = cmd.words.find((w, i) => ROOT_OR_HOME.has(w.value) && !SEPARATOR_OPTIONS.has(cmd.words[i - 1]?.value));
  if (!hit) return;
  block(
    'no-root-or-home',
    `\`${show(cmd)}\` aims at \`${hit.value}\`, the whole disk or the home folder`,
    'give it a project path',
  );
}

// ---- blocked hosts ----

const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/([^\s'"`<>()\\/?#]+)/gi;
const USER_AT_HOST = /^[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+)(?::.*)?$/;
const SCP_LIKE = /^(?:[^@\s/]+@)?([A-Za-z0-9.-]+|\[[^\]]+\]):(?!\/\/)/;
const VALUE_OPTIONS = {
  curl: ['-o', '-H', '-d', '-X', '-u', '-A', '-e', '-T', '-F', '-b', '-c', '-K', '-w', '-m', '-x', '-r', '-E', '-C', '-D', '-U', '-z', '--output', '--header', '--data', '--data-raw', '--data-binary', '--data-urlencode', '--request', '--user', '--user-agent', '--referer', '--upload-file', '--form', '--cookie', '--cookie-jar', '--config', '--write-out', '--max-time', '--proxy', '--range', '--cert', '--dump-header', '--connect-timeout', '--retry', '--cacert', '--key', '--resolve', '--connect-to'],
  wget: ['-O', '-o', '-a', '-P', '-U', '-t', '-T', '-e', '--output-document', '--output-file', '--directory-prefix', '--user-agent', '--tries', '--timeout', '--header', '--post-data'],
  ssh: ['-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-Q', '-R', '-S', '-W', '-w'],
  sftp: ['-b', '-c', '-D', '-F', '-i', '-J', '-l', '-o', '-P', '-R', '-S', '-s'],
  ping: ['-c', '-i', '-s', '-t', '-W', '-w', '-I', '-m'],
  nc: ['-p', '-s', '-w', '-i', '-X', '-x', '-q', '-I', '-O', '-T', '-V'],
  telnet: ['-l', '-n', '-e', '-b'],
};

export function normalizeHost(host) {
  let h = String(host).toLowerCase();
  h = h.slice(h.lastIndexOf('@') + 1);
  if (h.startsWith('[')) return h.slice(1, h.indexOf(']') === -1 ? undefined : h.indexOf(']'));
  h = h.replace(/:\d*$/, '').replace(/\.$/, '');
  return h;
}

// The config entry that blocks this host, or null. ".ru" is a suffix; "example.com" is that
// host and its subdomains.
export function hostBlocked(host, blocked) {
  const h = normalizeHost(host);
  if (!h) return null;
  for (const entry of blocked) {
    if (entry.startsWith('.')) {
      if (h.endsWith(entry) && h.length > entry.length) return entry;
    } else if (h === entry || h.endsWith(`.${entry}`)) {
      return entry;
    }
  }
  return null;
}

function blockHost(block, host, entry) {
  block(
    'blocked-hosts',
    `\`${normalizeHost(host)}\` is a blocked host in your house-rules config (\`${entry}\`)`,
    'use another source, or ask the user',
  );
}

function blockedHostsInBash(command, commands, ctx, block) {
  const blocked = ctx.config.blockedHosts;
  const hosts = [];
  for (const m of command.matchAll(URL_RE)) hosts.push(m[1]);
  for (const cmd of commands) {
    for (const w of cmd.words) {
      const m = USER_AT_HOST.exec(w.value);
      if (m) hosts.push(m[1]);
    }
    hosts.push(...networkHosts(cmd));
  }
  for (const host of hosts) {
    const entry = hostBlocked(host, blocked);
    if (entry) blockHost(block, host, entry);
  }
}

function operands(cmd, args = cmd.args) {
  const valueOptions = new Set(VALUE_OPTIONS[cmd.name] ?? []);
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (isOption(w)) {
      if (valueOptions.has(w.value)) i++;
      continue;
    }
    out.push(w);
  }
  return out;
}

// Bare host operands of network commands: `curl example.org/x`, `ssh host`, `scp f host:path`.
function networkHosts(cmd) {
  const name = cmd.name;
  const bareHost = (w) => w.value.split(/[/?#]/)[0];
  const scpHost = (w) => {
    const m = SCP_LIKE.exec(w.value);
    return m ? [m[1]] : [];
  };
  if (name === 'curl' || name === 'wget') return operands(cmd).filter((w) => !w.dynamic).map(bareHost);
  if (['ssh', 'sftp', 'ping', 'nc', 'telnet'].includes(name)) {
    const first = operands(cmd).find((w) => !w.dynamic);
    return first ? [bareHost(first).replace(/:.*$/, '')] : [];
  }
  if (name === 'scp' || name === 'rsync') return operands(cmd).flatMap(scpHost);
  if (name === 'git') {
    const { sub, rest } = gitSubcommand(cmd);
    if (['clone', 'fetch', 'pull', 'push'].includes(sub)) return operands(cmd, rest).flatMap(scpHost);
    if (sub === 'remote' && rest[0]?.value === 'add') return operands(cmd, rest.slice(1)).flatMap(scpHost);
  }
  return [];
}

// ---- git push ----

function gitSubcommand(cmd) {
  const args = cmd.args;
  let dir = null;
  let i = 0;
  while (i < args.length && isOption(args[i])) {
    const v = args[i].value;
    if (v === '-C') {
      dir = args[i + 1]?.value ?? null;
      i += 2;
    } else if (['-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'].includes(v)) {
      i += 2;
    } else {
      i++;
    }
  }
  return { sub: args[i]?.value ?? null, rest: args.slice(i + 1), dir };
}

function noPushToMerged(cmd, ctx, block) {
  if (cmd.name !== 'git') return;
  const { sub, rest, dir } = gitSubcommand(cmd);
  if (sub !== 'push') return;
  const cwd = dir ? resolve(ctx.cwd, dir) : ctx.cwd;
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i];
    const v = w.value;
    if (['--all', '--mirror', '--tags', '--delete', '-d', '--dry-run', '-n', '--prune'].includes(v)) return;
    if (['-o', '--push-option', '--repo', '--receive-pack', '--exec'].includes(v)) {
      i++;
      continue;
    }
    if (isOption(w)) continue;
    positional.push(w);
  }
  if (positional.some((w) => w.dynamic)) return;
  let branches = positional.slice(1).map((w) => w.value.replace(/^\+/, '').split(':')[0].replace(/^refs\/heads\//, ''));
  if (!branches.length) branches = ['HEAD'];
  for (let branch of branches) {
    if (!branch) continue; // `:x` deletes a remote branch
    if (branch === 'HEAD') branch = ctx.gitBranch(cwd);
    if (!branch || branch === 'HEAD') continue;
    const states = ctx.gh(branch, cwd);
    if (!Array.isArray(states)) continue;
    if (states.includes('MERGED') && !states.includes('OPEN')) {
      block(
        'no-push-to-merged',
        `\`${show(cmd)}\` pushes \`${branch}\`, whose pull request is already merged and none is open`,
        'open a new issue and start a new branch from the latest main',
      );
    }
  }
}

export function currentBranch(cwd) {
  const r = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8', timeout: 5000 });
  if (r.error || r.status !== 0) return null;
  const branch = r.stdout.trim();
  return branch && branch !== 'HEAD' ? branch : null;
}

// The states of the branch's pull requests, or null when gh is missing, fails or times out.
export function ghPrStates(branch, cwd) {
  const r = spawnSync('gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'state', '--limit', '20'], {
    cwd,
    encoding: 'utf8',
    timeout: 5000,
  });
  if (r.error || r.status !== 0) return null;
  try {
    const prs = JSON.parse(r.stdout);
    return Array.isArray(prs) ? prs.map((pr) => pr?.state) : null;
  } catch {
    return null;
  }
}

// ---- Edit, Write, MultiEdit, NotebookEdit ----

function checkEdit(tool, ti, ctx, on, block) {
  const file = typeof ti.file_path === 'string' ? ti.file_path : typeof ti.notebook_path === 'string' ? ti.notebook_path : null;
  if (!file) return;
  if (CONFIG_FILES.has(basename(file))) {
    block('config', 'the user edits house-rules config by hand', 'tell the user what to change in it');
  }
  if (!on('blocked-content') || !ctx.config.blockedContent.length) return;
  const texts = [];
  if (tool === 'Write') texts.push(ti.content);
  if (tool === 'Edit') texts.push(ti.new_string);
  if (tool === 'MultiEdit' && Array.isArray(ti.edits)) texts.push(...ti.edits.map((e) => e?.new_string));
  if (tool === 'NotebookEdit') texts.push(ti.new_source);
  const strings = texts.filter((t) => typeof t === 'string');
  const path = projectPath(file, ctx);
  for (const entry of ctx.config.blockedContent) {
    if (!entry.matcher.test(path)) continue;
    if (!strings.some((t) => entry.pattern.test(t))) continue;
    block(
      'blocked-content',
      `the new content of ${path} breaks a rule in your house-rules config for \`${entry.glob}\`: ${entry.reason}`,
      `leave that content out of files matching \`${entry.glob}\``,
    );
  }
}

// The file's path relative to the project folder, with forward slashes; absolute when outside.
function projectPath(file, ctx) {
  const abs = resolve(ctx.projectDir, file);
  const rel = relative(ctx.projectDir, abs);
  const path = rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : abs;
  return path.split(sep).join('/');
}

// ---- paths ----

function expandHome(value, home) {
  if (value === '~') return home;
  if (value.startsWith('~/')) return join(home, value.slice(2));
  return value;
}

// realpath for paths that may not exist: the deepest existing folder resolved, the rest kept.
function realish(path) {
  const rest = [];
  let p = resolve(path);
  for (;;) {
    try {
      return join(realpathSync(p), ...rest.reverse());
    } catch {
      const parent = dirname(p);
      if (parent === p) return resolve(path);
      rest.push(basename(p));
      p = parent;
    }
  }
}
