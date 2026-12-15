#!/usr/bin/env node
/**
 * 受保護路徑檢查（CLAUDE.md §3.1、01_開發流程.md §9）。
 * 修改這些路徑的 PR 必須有 contract-change 標籤。
 * 用法：BASE_REF=origin/main PR_LABELS="a,b" node scripts/check-protected-paths.mjs
 */
import { execFileSync } from 'node:child_process';

const PROTECTED = [
  /^packages\/game-rules\/test\/scenarios\//,
  /^packages\/game-rules\/src\/invariants\.ts$/,
  /^packages\/protocol\/src\//,
  /^packages\/catalog\/data\/.*\.source\.json$/,
  /^packages\/catalog\/src\/schema\.ts$/,
  /^docs\/rules\//,
  /^CLAUDE\.md$/,
  /^scripts\/check-protected-paths\.mjs$/,
  /^eslint\.config\.js$/,
  /^\.dependency-cruiser\.cjs$/,
  /^\.github\/workflows\//,
];

const base = process.env.BASE_REF ?? 'origin/main';
const labels = (process.env.PR_LABELS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const changed = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);
const hits = changed.filter((f) => PROTECTED.some((re) => re.test(f)));

if (hits.length === 0) {
  console.log('受保護路徑：無變更');
} else if (labels.includes('contract-change')) {
  console.log(`受保護路徑有變更，已有 contract-change 標籤：\n  ${hits.join('\n  ')}`);
} else {
  console.error(
    `以下受保護檔案被修改，但 PR 沒有 contract-change 標籤（需人類核准）：\n  ${hits.join('\n  ')}`,
  );
  process.exit(1);
}
