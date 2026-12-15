#!/usr/bin/env node
/**
 * Claude Code PreToolUse hook：編輯受保護檔案前就擋下（CLAUDE.md §3.1）。
 * 任務卡明確允許時，由人類以環境變數 TAVERN_CONTRACT_CHANGE=1 啟動 Claude Code。
 * 結束碼 2 會阻止這次編輯，stderr 會回饋給 agent。
 */
import { relative, resolve, sep } from 'node:path';
import { isProtected } from '../../scripts/protected-paths.mjs';

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const input = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
const file = input?.tool_input?.file_path ?? input?.tool_input?.notebook_path;
if (!file) process.exit(0);

const root = resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
const rel = relative(root, resolve(root, file)).split(sep).join('/');
if (rel.startsWith('..')) process.exit(0);

if (isProtected(rel) && process.env.TAVERN_CONTRACT_CHANGE !== '1') {
  console.error(
    `「${rel}」是受保護檔案（CLAUDE.md §3.1），不能修改。\n` +
      '若任務卡允許修改，請停下來在回報中說明，由人類以 TAVERN_CONTRACT_CHANGE=1 重新啟動。\n' +
      '不要改用其他方式（例如 shell 指令）繞過。',
  );
  process.exit(2);
}
