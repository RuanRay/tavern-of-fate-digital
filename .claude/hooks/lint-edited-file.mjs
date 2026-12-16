#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook：每次編輯後立即對該檔案跑 ESLint，錯誤回饋給 agent。
 * 型別檢查較慢，留給 /verify 與 CI。
 */
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const input = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
const file = input?.tool_input?.file_path;
if (!file || !/\.(ts|vue|js|mjs|cjs)$/.test(file)) process.exit(0);

const root = resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
const abs = resolve(root, file);
if (!existsSync(abs)) process.exit(0);

try {
  // 經 shell 執行：Windows 上 pnpm 是 .cmd；路徑加引號以防空格
  execSync(`pnpm exec eslint --no-warn-ignored "${abs}"`, { cwd: root, stdio: 'pipe' });
} catch (err) {
  const out = `${err.stdout ?? ''}${err.stderr ?? ''}`.trim();
  console.error(`ESLint 發現問題，請修正（不得以註解停用規則）：\n${out}`);
  process.exit(2);
}
