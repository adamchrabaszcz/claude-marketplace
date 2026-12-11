// A small glob matcher for blockedContent, so the hook doesn't depend on a Node version's
// path.matchesGlob: `**` any depth (none included), `*` within one path segment, `?` one
// character, `{a,b}` alternatives. Everything else is literal.

export function globToRegExp(glob) {
  let re = '';
  let braces = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const segmentStart = i === 0 || glob[i - 1] === '/';
        if (segmentStart && glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
          continue;
        }
        if (segmentStart && i + 2 === glob.length) {
          re += '.*';
          i += 1;
          continue;
        }
        i += 1;
      }
      re += '[^/]*';
      continue;
    }
    if (c === '?') {
      re += '[^/]';
      continue;
    }
    if (c === '{' && glob.indexOf('}', i) !== -1) {
      braces++;
      re += '(?:';
      continue;
    }
    if (c === ',' && braces > 0) {
      re += '|';
      continue;
    }
    if (c === '}' && braces > 0) {
      braces--;
      re += ')';
      continue;
    }
    re += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  re += ')'.repeat(braces);
  return new RegExp(`^${re}$`);
}

export function matchesGlob(path, glob) {
  return globToRegExp(glob).test(path);
}
