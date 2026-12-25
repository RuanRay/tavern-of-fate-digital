/**
 * 存檔與還原（任務 P2-03，規格書 §13.1、§5.2）。
 * 每個動作追加到 actions.jsonl；每個玩家回合結束（與遊戲結束）存完整快照。
 * 還原＝讀快照＋重播快照之後的動作；只有同一 engineVersion 才重播。
 */
import {
  ENGINE_VERSION,
  applyAction,
  type EngineAction,
  type GameEvent,
  type GameState,
} from '@tavern/game-rules';
import type { Seat } from './room.ts';
import type { PauseInfo } from './session.ts';
import type { SaveMeta, Storage } from './storage/index.ts';

// ponytail: 與 apps/game-server/package.json 的 version 手動同步；打包（P4-01）時改由建置注入
export const APP_VERSION = '0.0.0';
export const SAVE_FORMAT_VERSION = 1;

export interface Snapshot {
  stateVersion: number;
  /** 快照包含了前幾個動作（重播時跳過 index 小於此值的紀錄） */
  actionCount: number;
  state: GameState;
}

export interface ActionLogEntry {
  index: number;
  at: number;
  actorPlayerId: string;
  action: EngineAction;
  /** 這個動作產生的事件（還原時重建紀錄，§12.6）；舊存檔沒有 */
  events?: GameEvent[];
}

export interface Restored {
  state: GameState;
  stateVersion: number;
  actionCount: number;
  createdAt: number;
  /** 從開局起每個動作的事件 */
  pastEvents: GameEvent[][];
  /** 存檔時的暫停狀態與最後更新時間（還原時把停機期間也算成暫停） */
  pause: PauseInfo | null;
  updatedAt: number;
}

/**
 * 還原後一律暫停（§13.8）。停機期間不算本局時間：從存檔最後一次活動（暫停開始或最後動作）
 * 到現在都計入暫停時間。
 * ponytail: 當機時間無從得知，以最後一次寫檔估計；最後動作到當機之間的時間會少算
 */
export function pauseAfterRestore(r: Restored, now: number): number {
  const lastActive = r.pause?.paused ? (r.pause.pausedAt ?? r.updatedAt) : r.updatedAt;
  return (r.pause?.pausedMs ?? 0) + Math.max(0, now - lastActive);
}

export class Recorder {
  /**
   * 動作紀錄有缺口（寫入失敗）：之後只寫完整快照直到成功，
   * 不接著附加紀錄，否則重播會因缺一筆而整個讀不回來
   */
  private dirty = false;

  constructor(
    private readonly storage: Storage,
    private readonly seats: () => Seat[],
    private readonly now: () => number,
    private actionCount = 0,
    private readonly createdAt = now(),
    private pause: PauseInfo = { paused: false, pausedAt: null, pausedMs: 0 },
  ) {}

  /** 暫停或繼續：寫進 meta（不寫動作紀錄、不影響重播） */
  setPause(gameId: string, pause: PauseInfo): void {
    this.pause = pause;
    this.storage.writePause(gameId, pause, this.now());
  }

  private meta(s: GameState): SaveMeta {
    return {
      gameId: s.gameId,
      createdAt: this.createdAt,
      updatedAt: this.now(),
      status: s.phase === 'GAME_OVER' ? 'FINISHED' : 'IN_PROGRESS',
      players: s.turnOrder.map((id) => ({
        nickname: s.players[id]?.nickname ?? id,
        roleId: s.players[id]?.roleId ?? '',
      })),
      round: Math.floor(s.stats.actionCount / Math.max(1, s.turnOrder.length)),
      appVersion: APP_VERSION,
      engineVersion: ENGINE_VERSION,
      saveFormatVersion: SAVE_FORMAT_VERSION,
      seats: this.seats(),
      pause: this.pause,
    };
  }

  snapshot(s: GameState, stateVersion: number): void {
    const snap: Snapshot = { stateVersion, actionCount: this.actionCount, state: s };
    if (this.storage.writeSnapshot(this.meta(s), snap)) this.dirty = false;
  }

  /** 撤銷：拿掉最後一筆動作紀錄，並以撤銷後的狀態重存快照 */
  undo(s: GameState, stateVersion: number): void {
    this.actionCount -= 1;
    // 紀錄刪不掉就不寫快照：磁碟上維持撤銷前的完整狀態
    if (!this.dirty && !this.storage.dropLastAction(s.gameId)) this.dirty = true;
    else this.snapshot(s, stateVersion);
  }

  /** 每個成功的動作都記錄；回合換人或遊戲結束時另存快照 */
  record(
    prev: GameState,
    action: EngineAction,
    next: GameState,
    stateVersion: number,
    events: GameEvent[] = [],
  ): void {
    const entry: ActionLogEntry = {
      index: this.actionCount,
      at: this.now(),
      actorPlayerId: 'playerId' in action ? action.playerId : 'SYSTEM',
      action,
      events,
    };
    this.actionCount += 1;
    if (!this.dirty && !this.storage.appendAction(next.gameId, entry, entry.at)) this.dirty = true;
    // 中途加入時座位名單變了，meta 要立刻更新
    const joined = action.type === 'PLAYER_JOIN';
    if (this.dirty || joined || next.turnOwnerId !== prev.turnOwnerId || next.phase === 'GAME_OVER')
      this.snapshot(next, stateVersion);
  }
}

/** 讀存檔並重播；失敗回傳原因（不丟錯，讓房主看到訊息） */
export function restoreGame(storage: Storage, saveId: string): Restored | string {
  const save = storage.readSave(saveId);
  if (!save) return '存檔損毀或不存在';
  if (save.meta.engineVersion !== ENGINE_VERSION) return '存檔來自不同版本的規則引擎';
  const snap = save.snapshot as Snapshot;
  let state = snap.state;
  let { stateVersion, actionCount } = snap;
  const all = (save.actions as ActionLogEntry[]).sort((a, b) => a.index - b.index);
  const pastEvents = all.map((e) => e.events ?? []);
  const entries = all.filter((e) => e.index >= snap.actionCount);
  for (const e of entries) {
    if (e.index !== actionCount) return `動作紀錄缺漏（第 ${actionCount} 筆）`;
    const r = applyAction(state, e.action);
    if (r.error) return `重播第 ${e.index} 筆動作失敗：${r.error}`;
    state = r.state;
    stateVersion += 1;
    actionCount += 1;
  }
  return {
    state,
    stateVersion,
    actionCount,
    createdAt: save.meta.createdAt,
    pastEvents,
    pause: save.meta.pause ?? null,
    updatedAt: save.meta.updatedAt,
  };
}

/** 伺服器啟動時：最近一個未結束且讀得到的存檔 */
export function findResumable(storage: Storage): { saveId: string; seats: Seat[] } | null {
  for (const s of storage.listSaves()) {
    if (s.finished || s.status !== 'OK') continue;
    const save = storage.readSave(s.saveId);
    if (save) return { saveId: s.saveId, seats: save.meta.seats };
  }
  return null;
}
