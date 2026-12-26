/**
 * 可記錄、可重播的對局迴圈（任務 P1-37）。
 * 引擎的 simulate() 不保留動作紀錄且在凍結區，這裡用公開 API 重組同一個迴圈：
 * 開局方式、機器人亂數與每步檢查都與 simulate() 相同。
 */
import { createHash } from 'node:crypto';
import {
  ENGINE_VERSION,
  applyAction,
  checkInvariants,
  createGame,
  makeRand,
  randomAction,
  simulate,
  type EngineAction,
  type GameState,
  type Rand,
} from '@tavern/game-rules';

type NewGameConfig = Parameters<typeof createGame>[0];
export type SimPlayer = NewGameConfig['players'][number];

/** 失敗檔格式（任務卡 P1-37）：只靠種子與動作紀錄就能重播 */
export interface FailureFile {
  engineVersion: string;
  seed: number;
  players: SimPlayer[];
  actions: EngineAction[];
  error: string;
}

export interface GameRun {
  seed: number;
  players: SimPlayer[];
  state: GameState;
  actions: EngineAction[];
  victory: string | null;
  error: string | null;
}

// ponytail: simulator 不依賴 @tavern/protocol（改依賴要動 lockfile，任務卡不允許），
// 預設房規從 simulate() 的初始局面取得，保證與引擎模擬器一致。
const DEFAULT_RULES = simulate(3, 1, 0).state.houseRules;

export const makePlayers = (n: number): SimPlayer[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `玩家${i + 1}`,
    isHost: i === 0,
  }));

export function newGame(players: SimPlayer[], seed: number): GameState {
  return createGame({
    gameId: `g${seed}`,
    seed: [seed, seed * 7 + 1, seed * 13 + 3, 99],
    players,
    houseRules: DEFAULT_RULES,
    startedAt: 0,
  });
}

/** 執行一個動作並做每步檢查；正常對局與重播共用，錯誤訊息才會一致 */
export function stepOnce(
  s: GameState,
  a: EngineAction,
): { state: GameState; error: string | null } {
  try {
    const r = applyAction(s, a);
    if (r.error) return { state: s, error: `動作被拒：${r.error} ${JSON.stringify(a)}` };
    const inv = checkInvariants(r.state, {
      settled:
        r.events.some((e) => e.t === 'TURN_START') &&
        r.state.pending?.kind === 'FREE_ACTION' &&
        r.state.turnStep === 'FREE_A',
    });
    return { state: r.state, error: inv.length > 0 ? inv.join('；') : null };
  } catch (e) {
    return { state: s, error: `例外：${(e as Error).stack ?? String(e)}` };
  }
}

const deadlock = (s: GameState) => `死鎖：pending=${JSON.stringify(s.pending)?.slice(0, 200)}`;

export interface PlayOptions {
  maxSteps?: number;
  /** 在第幾步之前做一次 JSON 往返（A3 中途往返測試） */
  roundTripAt?: number;
  /** 換掉機器人選動作的方式（測試用來注入錯誤） */
  pick?: (s: GameState, rand: Rand, step: number) => EngineAction | null;
}

export function playGame(n: number, seed: number, opts: PlayOptions = {}): GameRun {
  const players = makePlayers(n);
  let s = newGame(players, seed);
  const rand = makeRand(seed);
  const pick = opts.pick ?? ((st: GameState, r: Rand) => randomAction(st, r));
  const actions: EngineAction[] = [];
  const done = (error: string | null): GameRun => ({
    seed,
    players,
    state: s,
    actions,
    victory: error ? null : (s.result?.victoryType ?? null),
    error,
  });
  for (let step = 0; step < (opts.maxSteps ?? 20000) && s.phase !== 'GAME_OVER'; step++) {
    if (step === opts.roundTripAt) s = JSON.parse(JSON.stringify(s)) as GameState;
    const a = pick(s, rand, step);
    if (!a) return done(deadlock(s));
    actions.push(a);
    const r = stepOnce(s, a);
    s = r.state;
    if (r.error) return done(r.error);
  }
  return done(s.phase === 'GAME_OVER' ? null : '步數用完');
}

export function toFailure(run: GameRun): FailureFile {
  return {
    engineVersion: ENGINE_VERSION,
    seed: run.seed,
    players: run.players,
    actions: run.actions,
    error: run.error ?? '',
  };
}

/** 依序套用動作紀錄，不重新擲亂數；回傳停下的步數（從 1 起算，0＝動作全部成功）與錯誤 */
export function replay(f: Pick<FailureFile, 'seed' | 'players' | 'actions'>): {
  state: GameState;
  step: number;
  error: string | null;
} {
  let s = newGame(f.players, f.seed);
  for (const [i, a] of f.actions.entries()) {
    const r = stepOnce(s, a);
    s = r.state;
    if (r.error) return { state: s, step: i + 1, error: r.error };
  }
  const stuck = s.phase !== 'GAME_OVER' && randomAction(s, makeRand(0)) === null;
  return { state: s, step: 0, error: stuck ? deadlock(s) : null };
}

export const stateHash = (s: GameState) =>
  createHash('sha256').update(JSON.stringify(s)).digest('hex');

/** 問題回報資料夾的重播（任務 P2-23）：起點狀態＋之後的動作，回傳最後狀態 */
export function replayFrom(
  start: GameState,
  actions: readonly EngineAction[],
): { state: GameState; step: number; error: string | null } {
  let s = start;
  for (const [i, a] of actions.entries()) {
    const r = stepOnce(s, a);
    s = r.state;
    if (r.error) return { state: s, step: i + 1, error: r.error };
  }
  return { state: s, step: 0, error: null };
}
