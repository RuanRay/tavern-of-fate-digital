/**
 * 模擬器（規格書 §15.3）：3～6 人各跑 N 局（預設各 250 局，共 1,000 局），
 * 每一步檢查不變量；有死鎖或違反時印出種子並以代碼 1 結束。
 * 用法：pnpm --filter @tavern/simulator sim [-- --per 250 --seed 1]
 */
import { simulate } from '@tavern/game-rules';

function arg(name: string, def: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(v) ? v : def;
}

const per = arg('per', 250);
const base = arg('seed', 1);
const tally: Record<string, number> = {};
const steps: number[] = [];
const errors: string[] = [];
const t0 = performance.now();
for (let n = 3; n <= 6; n++) {
  for (let i = 0; i < per; i++) {
    const seed = base + n * 100000 + i;
    const r = simulate(n, seed);
    if (r.error) errors.push(`${n} 人 種子 ${seed} 第 ${r.steps} 步：${r.error.slice(0, 500)}`);
    else {
      tally[r.victory ?? '?'] = (tally[r.victory ?? '?'] ?? 0) + 1;
      steps.push(r.state.stats.actionCount);
    }
  }
}
const ms = performance.now() - t0;
const total = per * 4;
console.log(`共 ${total} 局，失敗 ${errors.length} 局，平均每局 ${(ms / total).toFixed(0)} ms`);
console.log('勝利類型：', tally);
if (steps.length > 0)
  console.log(`平均行動數：${(steps.reduce((a, b) => a + b, 0) / steps.length).toFixed(1)}`);
for (const e of errors.slice(0, 10)) console.log(e);
process.exit(errors.length > 0 ? 1 : 0);
