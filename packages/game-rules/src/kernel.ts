/**
 * 引擎核心：效果堆疊執行迴圈、決策請求、事件。
 * applyAction 先深拷貝輸入狀態，之後只修改拷貝，所以對外是純函式（規格書 §5.1）。
 */
import type { DecisionKind, DecisionOption } from '@tavern/protocol';
import type {
  DecisionData,
  Frame,
  GameEvent,
  GameEventBody,
  GameState,
  PlayerId,
} from './state/types.ts';

export type S = GameState;
export type OpFn<F extends Frame> = (s: S, f: F) => void;

const OPS: Record<string, OpFn<Frame>> = {};

/** 註冊效果指令。F 為該指令的參數型別（全部可 JSON 化） */
export function defineOp<F extends Frame>(
  name: F['op'] & string,
  fn: OpFn<F>,
): (args: Omit<F, 'op'>) => F {
  if (OPS[name]) throw new Error(`效果指令重複註冊：${name}`);
  OPS[name] = (s, f) => fn(s, f as F);
  return (args) => ({ ...args, op: name }) as F;
}

export function hasOp(name: string): boolean {
  return name in OPS;
}

/** 依序執行：frames[0] 先執行 */
export function push(s: S, ...frames: Frame[]): void {
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (f) s.effectStack.push(f);
  }
}

let sink: GameEvent[] | null = null;

export function emit(s: S, e: GameEventBody): void {
  s.seq.event += 1;
  sink?.push({ ...e, seq: s.seq.event } as GameEvent);
}

export const MAX_INSTRUCTIONS_PER_TURN = 500;

export class EngineError extends Error {}

export function withEvents<T>(fn: () => T): { result: T; events: GameEvent[] } {
  const prev = sink;
  const events: GameEvent[] = [];
  sink = events;
  try {
    return { result: fn(), events };
  } finally {
    sink = prev;
  }
}

/** 執行堆疊直到需要玩家回應或遊戲結束 */
const recent: string[] = [];
export function run(s: S): void {
  while (s.phase !== 'GAME_OVER' && !s.pending) {
    const f = s.effectStack.pop();
    if (!f) return;
    const fn = OPS[f.op];
    if (!fn) throw new EngineError(`未知的效果指令：${f.op}`);
    s.turn.instructionCount += 1;
    recent.push(f.op);
    if (recent.length > 12) recent.shift();
    if (s.turn.instructionCount > MAX_INSTRUCTIONS_PER_TURN) {
      throw new EngineError(
        `單一回合效果指令超過 ${MAX_INSTRUCTIONS_PER_TURN}（疑似無限迴圈）：${recent.join(' → ')} 堆疊 ${s.effectStack.length} 骰 ${JSON.stringify(s.dice)?.slice(0, 300)}`,
      );
    }
    fn(s, f);
  }
}

export interface AskSpec {
  responder: PlayerId;
  subject?: PlayerId;
  kind: DecisionKind;
  prompt: string;
  options: DecisionOption[];
  defaultOptionId?: string;
  pick?: { min: number; max: number };
  excluded?: { id: string; reason: string }[];
  peek?: boolean;
  /** 私下決策（反應、擲骰道具）：大螢幕不顯示是誰在決定 */
  secret?: boolean;
  /** 只有一個選項時也要問（例如需要玩家確認看過牌面） */
  always?: boolean;
}

/**
 * 需要玩家選擇。已有回應時直接回傳；只有一個選項時自動選；否則建立待決事項並回傳 null，
 * 呼叫端應立即 return，回應送達後同一格會帶著 answer 再執行一次。
 */
export function ask(s: S, f: Frame, spec: AskSpec): string[] | null {
  if (f.answer) return f.answer;
  const first = spec.options[0];
  if (!first) throw new EngineError(`決策沒有任何選項：${spec.prompt}`);
  const pick = spec.pick ?? { min: 1, max: 1 };
  if (spec.options.length === 1 && pick.min === 1 && pick.max === 1 && !spec.always)
    return [first.id];
  s.seq.decision += 1;
  const request: DecisionData = {
    decisionId: `d${s.seq.decision}`,
    responderPlayerId: spec.responder,
    subjectPlayerId: spec.subject ?? spec.responder,
    kind: spec.kind,
    prompt: spec.prompt,
    options: spec.options,
    pick,
    ...(spec.excluded && spec.excluded.length > 0 ? { excluded: spec.excluded } : {}),
    defaultOptionId: spec.defaultOptionId ?? first.id,
    ...(spec.peek ? { peek: true } : {}),
    public: !spec.secret,
    secret: spec.secret ?? false,
  };
  s.pending = { kind: 'DECISION', request, frame: f };
  if (spec.secret) emit(s, { t: 'FATE_FLOWING' });
  return null;
}

export const opt = (
  id: string,
  label: string,
  extra: Partial<DecisionOption> = {},
): DecisionOption => ({
  id,
  label,
  ...extra,
});

/** 複製效果框並套用修改，去掉上一個決策的回應（用於「下一步」） */
export function again<F extends Frame>(f: F, patch: Partial<Omit<F, 'op'>> = {}): F {
  const c: Frame = { ...f, ...patch };
  delete c.answer;
  return c as F;
}
