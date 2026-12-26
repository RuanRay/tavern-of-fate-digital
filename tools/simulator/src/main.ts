/**
 * 模擬器（規格書 §15.3、任務 P1-37）。
 *   pnpm sim --per N --seed S [--out dir] [--json]   3～6 人各跑 N 局；失敗寫出 failure-<seed>.json
 *   pnpm sim --replay <failure.json|資料夾>            依動作紀錄重播，重現同一步的同一個錯誤
 *   pnpm sim --hash --per N --seed S                   輸出每局最終狀態的 SHA-256
 * 有失敗（或重播無法重現）時以代碼 1 結束。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { EngineAction, GameState } from '@tavern/game-rules';
import { playGame, replay, replayFrom, stateHash, toFailure, type FailureFile } from './run.ts';

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const str = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const num = (name: string, def: number) => {
  const v = Number(str(name));
  return Number.isFinite(v) ? v : def;
};
// pnpm --filter 會把工作目錄切到 tools/simulator；相對路徑以使用者下指令的位置為準
const fromUser = (p: string) => resolve(process.env['INIT_CWD'] ?? process.cwd(), p);

/** 問題回報資料夾（規格書 §15.4）：重播到回報當下，狀態雜湊要和快照相同 */
function replayReport(dir: string): number {
  const read = (file: string) => readFileSync(join(dir, file), 'utf8');
  const initial = JSON.parse(read('initial.json')) as { state: GameState; from: number };
  const snapshot = JSON.parse(read('snapshot.json')) as { state: GameState };
  const actions = read('actions.jsonl')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as { index: number; action: EngineAction })
    .filter((e) => e.index >= initial.from)
    .map((e) => e.action);
  const r = replayFrom(initial.state, actions);
  const same = !r.error && stateHash(r.state) === stateHash(snapshot.state);
  console.log(`${dir}\n  ${actions.length} 個動作，狀態雜湊 ${stateHash(r.state)}`);
  console.log(`  ${same ? '已重現回報當下的狀態' : `無法重現：${r.error ?? '最後狀態不同'}`}`);
  return same ? 0 : 1;
}

function runReplay(target: string): number {
  const path = fromUser(target);
  if (statSync(path).isDirectory() && existsSync(join(path, 'report.json')))
    return replayReport(path);
  const files = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((f) => /^failure-.*\.json$/.test(f))
        .map((f) => join(path, f))
    : [path];
  if (files.length === 0) {
    console.log(`${path} 裡沒有 failure-*.json`);
    return 1;
  }
  let bad = 0;
  for (const file of files) {
    const f = JSON.parse(readFileSync(file, 'utf8')) as FailureFile;
    const r = replay(f);
    const step = r.step || f.actions.length;
    const same = r.error === f.error;
    if (!same) bad++;
    console.log(`${file}\n  種子 ${f.seed}，${f.players.length} 人，${f.actions.length} 個動作`);
    console.log(
      `  ${same ? '已重現' : '無法重現'}：第 ${step} 步 ${r.error?.slice(0, 500) ?? '（沒有錯誤）'}`,
    );
  }
  return bad > 0 ? 1 : 0;
}

function runSim(): number {
  const per = num('per', 250);
  const base = num('seed', 1);
  const json = flag('json');
  const hash = flag('hash');
  const out = fromUser(str('out') ?? 'sim-out');
  const tally: Record<string, number> = {};
  const actionCounts: number[] = [];
  const failures: string[] = [];
  const hashes: { players: number; seed: number; hash: string }[] = [];
  const t0 = performance.now();
  for (let n = 3; n <= 6; n++) {
    for (let i = 0; i < per; i++) {
      const seed = base + n * 100000 + i;
      const run = playGame(n, seed);
      if (hash) hashes.push({ players: n, seed, hash: stateHash(run.state) });
      if (run.error) {
        mkdirSync(out, { recursive: true });
        const file = join(out, `failure-${seed}.json`);
        writeFileSync(file, `${JSON.stringify(toFailure(run), null, 2)}\n`, 'utf8');
        failures.push(
          `${n} 人 種子 ${seed} 第 ${run.actions.length} 步：${run.error.slice(0, 500)}\n  → ${file}`,
        );
      } else {
        tally[run.victory ?? '?'] = (tally[run.victory ?? '?'] ?? 0) + 1;
        actionCounts.push(run.state.stats.actionCount);
      }
    }
  }
  const total = per * 4;
  const ok = total - failures.length;
  const summary = {
    total,
    failed: failures.length,
    victoryRatio: Object.fromEntries(
      Object.entries(tally).map(([k, v]) => [k, ok > 0 ? Number((v / ok).toFixed(4)) : 0]),
    ),
    victoryCount: tally,
    avgActions: ok > 0 ? Number((actionCounts.reduce((a, b) => a + b, 0) / ok).toFixed(1)) : 0,
    avgMs: Number(((performance.now() - t0) / total).toFixed(1)),
  };
  if (json) {
    console.log(JSON.stringify(hash ? { ...summary, hashes } : summary, null, 2));
  } else {
    if (hash) for (const h of hashes) console.log(`${h.players} 人 種子 ${h.seed} ${h.hash}`);
    console.log(`共 ${total} 局，失敗 ${failures.length} 局，平均每局 ${summary.avgMs} ms`);
    const pct = Object.entries(summary.victoryRatio).map(
      ([k, v]) => `${k} ${(v * 100).toFixed(1)}%`,
    );
    console.log(`勝利類型：${pct.join('、') || '（無）'}`);
    console.log(`平均行動數：${summary.avgActions}`);
    for (const e of failures.slice(0, 10)) console.log(e);
  }
  return failures.length > 0 ? 1 : 0;
}

const target = str('replay');
process.exit(target ? runReplay(target) : runSim());
