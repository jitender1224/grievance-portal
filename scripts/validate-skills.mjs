#!/usr/bin/env node
// Lints every .claude/skills/*/SKILL.md: frontmatter fields, name==folder, linked files exist.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
const root = process.cwd(), dir = join(root, '.claude/skills');
let errors = 0;
const fail = (m) => { console.error('FAIL', m); errors++; };
for (const name of readdirSync(dir)) {
  const f = join(dir, name, 'SKILL.md');
  if (!statSync(join(dir, name)).isDirectory() || !existsSync(f)) continue;
  const t = readFileSync(f, 'utf8');
  const fm = t.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) { fail(`${name}: no frontmatter`); continue; }
  const body = fm[1];
  if (!new RegExp(`^name:\\s*${name}\\s*$`, 'm').test(body)) fail(`${name}: name must equal folder`);
  if (!/^description:/m.test(body)) fail(`${name}: missing description`);
  if (!/Use when/i.test(body)) fail(`${name}: description needs "Use when ..."`);
  for (const key of ['knowledge', 'rules']) {
    const m = body.match(new RegExp(`^${key}:\\n((?:\\s+- .*\\n?)+)`, 'm'));
    if (!m) { fail(`${name}: missing ${key}:`); continue; }
    for (const l of m[1].split('\n').filter(Boolean)) {
      const p = l.replace(/^\s*-\s*/, '').trim();
      if (!existsSync(resolve(root, p))) fail(`${name}: ${key} path not found: ${p}`);
    }
  }
  for (const [, link] of t.matchAll(/\]\((?!http)([^)#]+)\)/g))
    if (!existsSync(resolve(dirname(f), link))) fail(`${name}: broken link ${link}`);
  if (t.split('\n').length > 150) fail(`${name}: over 150 lines - split into REFERENCE.md`);
}
console.log(errors ? `${errors} problem(s)` : 'skills OK');
process.exit(errors ? 1 : 0);
