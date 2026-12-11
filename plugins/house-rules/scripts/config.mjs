// Reads the personal config: the account file and the project's local file, merged. Both
// are optional; a file that isn't valid JSON is skipped with a warning, never a block.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { globToRegExp } from './glob.mjs';

export function configPaths({ env, home, cwd }) {
  return [
    join(env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'house-rules.json'),
    join(env.CLAUDE_PROJECT_DIR || cwd, '.claude', 'house-rules.local.json'),
  ];
}

export function loadConfig({ env, home, cwd }) {
  const warnings = [];
  const files = configPaths({ env, home, cwd }).map((path) => readConfigFile(path, warnings));
  return { config: mergeConfigs(files, warnings), warnings };
}

export function readConfigFile(path, warnings) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    warnings.push(`house-rules: ${path} is not valid JSON, ignored (${err.message})`);
    return null;
  }
}

// Lists are a union: a project adds to the account's rules and can't switch one back on.
export function mergeConfigs(files, warnings = []) {
  const off = new Set();
  const hosts = new Set();
  const content = [];
  const seen = new Set();
  for (const file of files) {
    if (!file || typeof file !== 'object' || Array.isArray(file)) continue;
    for (const slug of strings(file.off)) off.add(slug);
    for (const host of strings(file.blockedHosts)) {
      const entry = host.trim().toLowerCase();
      if (entry && entry !== '.') hosts.add(entry);
    }
    for (const entry of Array.isArray(file.blockedContent) ? file.blockedContent : []) {
      if (!entry || typeof entry.glob !== 'string' || typeof entry.pattern !== 'string') continue;
      const key = JSON.stringify([entry.glob, entry.pattern, entry.reason]);
      if (seen.has(key)) continue;
      seen.add(key);
      let pattern;
      try {
        pattern = new RegExp(entry.pattern);
      } catch {
        warnings.push(`house-rules: blockedContent pattern ${JSON.stringify(entry.pattern)} is not a valid regular expression, ignored`);
        continue;
      }
      content.push({
        glob: entry.glob,
        matcher: globToRegExp(entry.glob),
        pattern,
        reason: typeof entry.reason === 'string' && entry.reason ? entry.reason : 'blocked content',
      });
    }
  }
  return { off, blockedHosts: [...hosts], blockedContent: content };
}

function strings(value) {
  return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
}
