#!/usr/bin/env node
/**
 * 實作 AI 守則的自動檢查（docs/tasks/00_實作AI守則.md）。
 * 1. 禁用寫法：eslint-disable、@ts-nocheck、@ts-expect-error、as any、as unknown as。
 * 2. 測試數量不得減少：與 scripts/test-baseline.json 比對（只能往上調，調整需人類核准）。
 * 3. 客戶端不得引用 game-rules（dependency-cruiser 之外的第二道檢查）。
 * 用法：node scripts/guard.mjs            檢查
 *       node scripts/guard.mjs --count    只印出目前各套件測試數
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const SCAN_ROOTS = ['packages', 'apps', 'tools', 'e2e'];
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.turbo',
  'coverage',
  '__screenshots__',
]);
const CODE = /\.(ts|tsx|mts|cts|js|mjs|vue)$/;

function walk(dir, out = []) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names) {
    if (SKIP_DIRS.has(n)) continue;
    const p = join(dir, n);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (CODE.test(n)) out.push(p);
  }
  return out;
}

const files = SCAN_ROOTS.flatMap((r) => walk(join(ROOT, r)));
const rel = (p) => relative(ROOT, p).split(sep).join('/');

const BANNED = [
  [/eslint-disable/, '以註解停用 ESLint'],
  [/@ts-nocheck/, '@ts-nocheck'],
  [/@ts-expect-error/, '@ts-expect-error'],
  [/@ts-ignore/, '@ts-ignore'],
  [/\bas\s+any\b/, 'as any'],
  [/\bas\s+unknown\s+as\b/, 'as unknown as（雙重轉型繞過型別）'],
];
const CLIENT = /^apps\/(screen-client|mobile-controller)\//;

const errors = [];
const counts = {};
for (const f of files) {
  const r = rel(f);
  const text = readFileSync(f, 'utf8');
  text.split('\n').forEach((line, i) => {
    for (const [re, what] of BANNED)
      if (re.test(line)) errors.push(`${r}:${i + 1} 禁用寫法：${what}`);
  });
  if (CLIENT.test(r) && /@tavern\/game-rules/.test(text))
    errors.push(`${r} 客戶端不得引用 @tavern/game-rules`);
  if (/\/(test|tests)\//.test(r) || /\.(test|spec)\.[a-z]+$/.test(r)) {
    const pkg = r.split('/').slice(0, 2).join('/');
    const n = (text.match(/(^|[^\w.])(it|test|scenario)(\.each\([^)]*\))?\(\s*['"`]/g) ?? [])
      .length;
    counts[pkg] = (counts[pkg] ?? 0) + n;
  }
}

if (process.argv.includes('--count')) {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 2));
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(join(ROOT, 'scripts/test-baseline.json'), 'utf8'));
for (const [pkg, min] of Object.entries(baseline.minimum)) {
  const now = counts[pkg] ?? 0;
  if (now < min) errors.push(`${pkg} 測試數 ${now} 少於基準 ${min}：不得刪除或合併既有測試`);
}

if (errors.length) {
  console.error(`守則檢查失敗（${errors.length} 項）：\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`守則檢查通過（掃描 ${files.length} 個檔案）`);
