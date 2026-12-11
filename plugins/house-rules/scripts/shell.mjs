// Just enough of bash to tell commands, words, redirects and operators apart, so a quoted
// `;`, a heredoc body or the inside of $(…) never reads as a separator. Anything it can't
// follow throws ParseError, and the caller lets the call through rather than guess.

export class ParseError extends Error {}

const WORD_BREAK = new Set([' ', '\t', '\r', '\n', ';', '&', '|', '(', ')', '<', '>']);
const OPERATORS = ['&&', '||', ';;', '|&', ';', '|', '&', '(', ')'];
const REDIRECTS = ['<<<', '<<-', '<<', '<>', '<&', '>>', '>|', '>&', '<', '>'];
// Reserved words that open or join a compound command without being a command themselves.
const GROUPING = new Set(['{', '}', '!', 'do', 'then', 'else', 'elif']);
// Commands that run the next word as the real command.
const WRAPPERS = new Set(['env', 'sudo', 'command', 'builtin', 'nohup', 'exec', 'time']);
export const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;

// Parses a whole command line. The result lists every simple command at this level (those in
// subshells, groups and loop bodies included), the pipelines, the top-level units (a pipeline
// or a compound command, each with the operator after it) and every `;` operator.
export function parse(src) {
  const ctx = { src, lineStarts: lineStartsOf(src), occupied: new Set(), comments: new Set() };
  const { tokens } = lex(ctx, 0, null);
  const script = build(ctx, tokens);
  script.lineOf = (pos) => lineOf(ctx, pos);
  // A comment line holds a comment and nothing else; a blank line holds nothing (heredoc
  // bodies and multi-line strings count as something).
  script.isCommentLine = (line) => ctx.comments.has(line) && !ctx.occupied.has(line);
  script.isBlankLine = (line) => !ctx.comments.has(line) && !ctx.occupied.has(line);
  return script;
}

// Every simple command, including those inside $(…), backticks and process substitutions.
export function allCommands(script) {
  const out = [];
  const walk = (s) => {
    for (const cmd of s.commands) {
      out.push(cmd);
      for (const sub of cmd.subs) walk(sub);
    }
  };
  walk(script);
  return out;
}

function lineStartsOf(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  return starts;
}

function lineOf(ctx, pos) {
  const starts = ctx.lineStarts;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function mark(ctx, from, to) {
  const last = lineOf(ctx, Math.max(from, to - 1));
  for (let line = lineOf(ctx, from); line <= last; line++) ctx.occupied.add(line);
}

// Lexes from `start` until the end, or until the `)` closing a $( (stop ')') or the closing
// backtick (stop '`'). Returns the tokens and the position after the closing character.
function lex(ctx, start, stop) {
  const { src } = ctx;
  const tokens = [];
  const heredocs = [];
  let pos = start;
  let depth = 0;
  while (pos < src.length) {
    const c = src[pos];
    if (c === ' ' || c === '\t' || c === '\r') {
      pos++;
      continue;
    }
    if (c === '\\' && src[pos + 1] === '\n') {
      pos += 2;
      continue;
    }
    if (c === '\n') {
      tokens.push({ type: 'op', value: '\n', start: pos, end: pos + 1, line: lineOf(ctx, pos) });
      pos = readHeredocBodies(ctx, pos + 1, heredocs);
      continue;
    }
    if (c === '#') {
      ctx.comments.add(lineOf(ctx, pos));
      const nl = src.indexOf('\n', pos);
      pos = nl === -1 ? src.length : nl;
      continue;
    }
    if (stop === '`' && c === '`') return { tokens, end: pos };
    if (stop === ')' && c === ')' && depth === 0) return { tokens, end: pos + 1 };

    // Process substitution: <(…) or >(…), a word whose inside is commands.
    if ((c === '<' || c === '>') && src[pos + 1] === '(') {
      const sub = lex(ctx, pos + 2, ')');
      const word = {
        type: 'word',
        value: src.slice(pos, sub.end),
        raw: src.slice(pos, sub.end),
        dynamic: true,
        quoted: false,
        procsub: true,
        subs: [build(ctx, sub.tokens)],
        start: pos,
        end: sub.end,
      };
      mark(ctx, pos, sub.end);
      tokens.push(word);
      pos = sub.end;
      continue;
    }

    // A redirect, with an optional fd number right before it (2>&1, 2>file).
    let fd = null;
    let at = pos;
    const fdMatch = /^\d+(?=[<>])/.exec(src.slice(pos, pos + 12));
    if (fdMatch) {
      fd = fdMatch[0];
      at = pos + fd.length;
    }
    let redirect = null;
    if (src[at] === '&' && src[at + 1] === '>' && fd === null) {
      redirect = src[at + 2] === '>' ? '&>>' : '&>';
    } else if (src[at] === '<' || src[at] === '>') {
      redirect = REDIRECTS.find((op) => src.startsWith(op, at));
    }
    if (redirect) {
      let p = at + redirect.length;
      while (src[p] === ' ' || src[p] === '\t') p++;
      if (p >= src.length || WORD_BREAK.has(src[p])) throw new ParseError(`${redirect} has no target`);
      const target = readWord(ctx, p, stop);
      const tok = { type: 'redir', op: redirect, fd, target, start: pos, end: target.end };
      if (redirect === '<<' || redirect === '<<-') {
        tok.heredoc = true;
        heredocs.push({ delim: target.value, strip: redirect === '<<-' });
      }
      mark(ctx, pos, target.end);
      tokens.push(tok);
      pos = target.end;
      continue;
    }

    const op = OPERATORS.find((o) => src.startsWith(o, pos));
    if (op) {
      if (op === '(') depth++;
      if (op === ')') depth--;
      tokens.push({ type: 'op', value: op, start: pos, end: pos + op.length, line: lineOf(ctx, pos) });
      mark(ctx, pos, pos + op.length);
      pos += op.length;
      continue;
    }

    const word = readWord(ctx, pos, stop);
    if (word.end === pos) throw new ParseError(`unexpected ${JSON.stringify(c)}`);
    mark(ctx, pos, word.end);
    tokens.push(word);
    pos = word.end;
  }
  if (stop === ')') throw new ParseError('unterminated $(');
  if (stop === '`') throw new ParseError('unterminated backtick');
  return { tokens, end: pos };
}

// Skips the bodies of the heredocs started on the line that just ended.
function readHeredocBodies(ctx, pos, heredocs) {
  const { src } = ctx;
  while (heredocs.length) {
    const { delim, strip } = heredocs.shift();
    for (;;) {
      if (pos >= src.length) throw new ParseError(`heredoc ${delim} has no end`);
      const nl = src.indexOf('\n', pos);
      const lineEnd = nl === -1 ? src.length : nl;
      let line = src.slice(pos, lineEnd);
      if (strip) line = line.replace(/^\t+/, '');
      ctx.occupied.add(lineOf(ctx, pos));
      pos = nl === -1 ? src.length : nl + 1;
      if (line === delim) break;
    }
  }
  return pos;
}

// A word: its value with quotes and escapes removed (expansions kept as written), whether it
// holds an expansion ($x, $(…), backticks), whether any of it was quoted or escaped, and the
// parsed commands of any $(…) or backticks inside it.
function readWord(ctx, pos, stop) {
  const { src } = ctx;
  const word = { type: 'word', value: '', raw: '', dynamic: false, quoted: false, subs: [], start: pos, end: pos };
  while (pos < src.length) {
    const c = src[pos];
    if (WORD_BREAK.has(c)) break;
    if (c === '`') {
      if (stop === '`') break;
      pos = readBacktick(ctx, pos, word);
      continue;
    }
    if (c === '\\') {
      if (pos + 1 >= src.length) {
        pos++;
        break;
      }
      if (src[pos + 1] !== '\n') {
        word.value += src[pos + 1];
        word.quoted = true;
      }
      pos += 2;
      continue;
    }
    if (c === "'") {
      const close = src.indexOf("'", pos + 1);
      if (close === -1) throw new ParseError('unterminated single quote');
      word.value += src.slice(pos + 1, close);
      word.quoted = true;
      pos = close + 1;
      continue;
    }
    if (c === '"') {
      pos = readDouble(ctx, pos, word);
      continue;
    }
    if (c === '$') {
      pos = readDollar(ctx, pos, word, false);
      continue;
    }
    word.value += c;
    pos++;
  }
  word.end = pos;
  word.raw = src.slice(word.start, pos);
  return word;
}

function readDouble(ctx, pos, word) {
  const { src } = ctx;
  word.quoted = true;
  pos++;
  while (pos < src.length) {
    const c = src[pos];
    if (c === '"') return pos + 1;
    if (c === '\\') {
      const next = src[pos + 1];
      if (next === undefined) break;
      if ('$`"\\'.includes(next)) word.value += next;
      else if (next !== '\n') word.value += c + next;
      pos += 2;
      continue;
    }
    if (c === '$') {
      pos = readDollar(ctx, pos, word, true);
      continue;
    }
    if (c === '`') {
      pos = readBacktick(ctx, pos, word);
      continue;
    }
    word.value += c;
    pos++;
  }
  throw new ParseError('unterminated double quote');
}

function readDollar(ctx, pos, word, inDouble) {
  const { src } = ctx;
  const next = src[pos + 1];
  if (next === '(' && src[pos + 2] === '(') {
    const end = skipBalanced(src, pos + 1, '(', ')');
    word.value += src.slice(pos, end);
    word.dynamic = true;
    return end;
  }
  if (next === '(') {
    const sub = lex(ctx, pos + 2, ')');
    word.subs.push(build(ctx, sub.tokens));
    word.value += src.slice(pos, sub.end);
    word.dynamic = true;
    return sub.end;
  }
  if (next === '{') {
    const end = skipBalanced(src, pos + 1, '{', '}');
    word.value += src.slice(pos, end);
    word.dynamic = true;
    return end;
  }
  if (next === "'" && !inDouble) {
    // $'…': ANSI-C quoting, where \' doesn't close.
    let p = pos + 2;
    while (p < src.length && src[p] !== "'") p += src[p] === '\\' ? 2 : 1;
    if (p >= src.length) throw new ParseError("unterminated $'");
    word.value += src.slice(pos + 2, p);
    word.quoted = true;
    return p + 1;
  }
  if (next === '"' && !inDouble) return readDouble(ctx, pos + 1, word);
  const name = /^[A-Za-z_][A-Za-z0-9_]*|^[0-9@*#?$!-]/.exec(src.slice(pos + 1, pos + 200));
  if (name) {
    word.value += `$${name[0]}`;
    word.dynamic = true;
    return pos + 1 + name[0].length;
  }
  word.value += '$';
  return pos + 1;
}

function readBacktick(ctx, pos, word) {
  const sub = lex(ctx, pos + 1, '`');
  word.subs.push(build(ctx, sub.tokens));
  word.value += ctx.src.slice(pos, sub.end + 1);
  word.dynamic = true;
  return sub.end + 1;
}

// From an opening bracket, the position after its matching close.
function skipBalanced(src, pos, open, close) {
  let depth = 0;
  for (let p = pos; p < src.length; p++) {
    const c = src[p];
    if (c === '\\') {
      p++;
      continue;
    }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return p + 1;
  }
  throw new ParseError(`unterminated ${open}`);
}

// Turns a token list into commands, pipelines and top-level units.
function build(ctx, tokens) {
  const script = { units: [], commands: [], pipelines: [], semicolons: [] };
  let unit = null;
  let pipeline = [];
  let cmd = null;
  let atCommand = true;
  let depth = 0; // open for/while/until/if/case
  let caseDepth = 0;
  let header = false; // inside `for x in …` before its `;` or newline
  let continued = false; // the line ended on | && or ||, so a newline doesn't end anything

  const newCommand = (tok) => ({ words: [], assignments: [], redirects: [], start: tok.start });
  const endCommand = () => {
    if (!cmd) return;
    finish(ctx, cmd);
    script.commands.push(cmd);
    pipeline.push(cmd);
    cmd = null;
  };
  const endPipeline = () => {
    endCommand();
    if (pipeline.length) script.pipelines.push(pipeline);
    pipeline = [];
  };
  const endUnit = (op) => {
    endPipeline();
    if (!unit) return;
    unit.op = op;
    script.units.push(unit);
    unit = null;
  };

  for (const tok of tokens) {
    if (tok.type === 'op') {
      const v = tok.value;
      if (v === ';') script.semicolons.push(tok);
      if (header && (v === ';' || v === '\n')) header = false;
      if (caseDepth) continue;
      if (v === '|' || v === '|&') {
        endCommand();
        continued = true;
        atCommand = true;
        continue;
      }
      if (v === '(' || v === ')') {
        endCommand();
        atCommand = true;
        continue;
      }
      if (v === '\n' && continued) continue;
      continued = v === '&&' || v === '||';
      if (depth > 0) endPipeline();
      else endUnit(tok);
      atCommand = true;
      continue;
    }

    continued = false;
    if (!unit) unit = { line: lineOf(ctx, tok.start), start: tok.start, op: null };
    if (caseDepth) {
      if (tok.type === 'word' && !tok.quoted && tok.value === 'case') caseDepth++;
      if (tok.type === 'word' && !tok.quoted && tok.value === 'esac' && --caseDepth === 0) depth--;
      continue;
    }
    if (header) continue;
    if (tok.type === 'redir') {
      if (!cmd) cmd = newCommand(tok);
      cmd.redirects.push(tok);
      continue;
    }
    if (atCommand && !tok.quoted) {
      const v = tok.value;
      if (GROUPING.has(v)) continue;
      if (v === 'done' || v === 'fi') {
        endCommand();
        depth = Math.max(0, depth - 1);
        continue;
      }
      if (v === 'for' || v === 'select') {
        depth++;
        header = true;
        continue;
      }
      if (v === 'while' || v === 'until' || v === 'if') {
        depth++;
        continue;
      }
      if (v === 'case') {
        depth++;
        caseDepth = 1;
        continue;
      }
      if (ASSIGNMENT.test(v)) {
        if (!cmd) cmd = newCommand(tok);
        cmd.assignments.push(tok);
        continue;
      }
    }
    if (!cmd) cmd = newCommand(tok);
    cmd.words.push(tok);
    atCommand = false;
  }
  endUnit(null);
  return script;
}

// Works out a command's name (past wrappers like env or sudo), its arguments and the
// commands nested in its words.
function finish(ctx, cmd) {
  const words = cmd.words;
  let i = 0;
  while (i < words.length && WRAPPERS.has(baseName(words[i].value))) {
    i++;
    while (i < words.length && (words[i].value.startsWith('-') || ASSIGNMENT.test(words[i].value))) i++;
  }
  cmd.name = i < words.length ? baseName(words[i].value) : null;
  cmd.args = words.slice(i + 1);
  cmd.line = lineOf(ctx, cmd.start);
  cmd.subs = [...words, ...cmd.assignments, ...cmd.redirects.map((r) => r.target)].flatMap((w) => w.subs);
}

function baseName(value) {
  return value.split('/').pop();
}
