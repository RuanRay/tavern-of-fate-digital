/**
 * 一局遊戲（任務 P2-02，規格書 §4.3～§4.5、§13.4）。
 * GameSession 持有 GameState 與 stateVersion；唯一改狀態的入口是 dispatch(action)。
 * 計時器與時間只存在這一層，引擎本身不計時。
 */
import {
  applyAction,
  duelAdjudicator,
  eventsToLog,
  findLeaks,
  toPrivateGamePart,
  toPublicGameView,
  type EngineAction,
  type GameEvent,
  type GameState,
  type SeatRuntime,
} from '@tavern/game-rules';
import type { CommandResult, PrivateView, PublicView } from '@tavern/protocol';
import { UndoHistory } from './undo-history.ts';

export interface ViewMsg {
  stateVersion: number;
  publicView: PublicView;
  privateView?: PrivateView;
}

/** 一條要收投影的連線：viewer 為 null 表示只看公開資料（大螢幕、未入座的手機） */
export interface Viewer {
  viewer: string | null;
  send: (msg: ViewMsg) => void;
}

export interface SessionOptions {
  /** 目前所有要收投影的連線 */
  viewers: () => Viewer[];
  /** 座位連線狀態（大螢幕顯示離線標記用） */
  seats: () => Record<string, SeatRuntime>;
  now: () => number;
  /** true：發現外洩直接丟錯（開發、測試）；false：不送並記錄（正式） */
  strictLeaks: boolean;
  /** 決策逾時（毫秒）；不給時用房規 decisionTimeoutSec */
  decisionTimeoutMs?: number;
  /** 目前代行房主職權的玩家（房主離線超過 30 秒時為暫代者，§13.3）；不給時為房主 */
  actingHostId?: () => string;
  /** 從舊版存檔遷移而來：遷移後的第一步不能撤銷（§13.10） */
  migrated?: boolean;
  /** 撤銷後通知存檔（移除最後一筆動作紀錄並重存快照） */
  onUndo?: (state: GameState, version: number) => void;
  /** 還原存檔時從這個版本接續 */
  stateVersion?: number;
  /** 每次狀態成功改變後呼叫（存檔用）；在送投影之前 */
  onCommit?: (prev: GameState, action: EngineAction, next: GameState, version: number) => void;
  /** 投影函式；只有外洩測試會替換 */
  project?: (s: GameSession, viewer: string | null) => ViewMsg;
  log?: (msg: string) => void;
}

const LOG_KEEP = 200;
const LOG_SHOW = 50;

export class GameSession {
  state: GameState;
  stateVersion = 0;
  /** 暫停本身由 P2-20 實作；這裡只負責暫停時拒絕動作 */
  paused = false;
  leaks = 0;
  private events: GameEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerFor: string | null = null;
  readonly history: UndoHistory;
  /** 等待動作者（或房主）同意的撤銷請求 */
  undoRequest: { requestId: string; responderId: string; actionText: string } | null = null;

  constructor(
    state: GameState,
    private readonly opts: SessionOptions,
  ) {
    this.state = state;
    this.stateVersion = opts.stateVersion ?? 0;
    this.history = new UndoHistory(state, opts.migrated ?? false);
  }

  /** 開局後第一次送投影並開始計時 */
  start(): void {
    this.broadcast();
    this.armTimer();
  }

  /** 唯一改狀態的入口：成功時版本 +1、送出投影、重設決策計時 */
  dispatch(action: EngineAction): CommandResult {
    // 暫停期間逾時也不代行；恢復後的計時由 P2-20 處理
    if (this.paused) {
      return { ok: false, code: 'PAUSED', message: '遊戲暫停中' };
    }
    const r = applyAction(this.state, action);
    if (r.error) return { ok: false, code: 'INVALID', message: r.error };
    const prev = this.state;
    this.state = r.state;
    this.stateVersion += 1;
    this.opts.onCommit?.(prev, action, r.state, this.stateVersion);
    this.history.record(prev, action, r.state);
    this.undoRequest = null; // 有新動作，舊的撤銷請求作廢
    this.events = [...this.events, ...r.events].slice(-LOG_KEEP);
    this.broadcast();
    this.armTimer();
    return { ok: true, stateVersion: this.stateVersion };
  }

  /** 撤銷上一步：從快照重播，版本照樣往前（客戶端只認更新的版本） */
  undo(): CommandResult {
    this.state = this.history.rewind();
    this.stateVersion += 1;
    this.undoRequest = null;
    this.opts.onUndo?.(this.state, this.stateVersion);
    this.broadcast();
    this.armTimer();
    return { ok: true, stateVersion: this.stateVersion };
  }

  askUndo(req: GameSession['undoRequest']): void {
    this.undoRequest = req;
    this.broadcast();
  }

  isOnline(playerId: string): boolean {
    return this.opts.seats()[playerId]?.connected ?? false;
  }

  private hostId(): string {
    const s = this.state;
    return this.opts.actingHostId?.() ?? s.turnOrder.find((id) => s.players[id]?.isHost) ?? '';
  }

  /** 對決回報不一致時的裁決者（§10.4；房主暫代見 §13.3）；不需要裁決時為 null */
  adjudicator(): string | null {
    const d = this.state.duel;
    if (d?.stage !== 'VERDICT') return null;
    const seats = this.opts.seats();
    return duelAdjudicator(this.state, this.hostId(), (id) => seats[id]?.connected ?? false);
  }

  /** 該連線看得到的完整投影 */
  view(viewer: string | null): ViewMsg {
    if (this.opts.project) return this.opts.project(this, viewer);
    const s = this.state;
    const seats = this.opts.seats();
    const hostId = this.hostId();
    const publicView: PublicView = {
      phase: s.phase === 'GAME_OVER' ? 'GAME_OVER' : 'IN_GAME',
      paused: this.paused,
      screenOnline: true,
      houseRules: s.houseRules,
      lobby: null,
      game: toPublicGameView(s, { seats, hostId, now: this.opts.now() }),
      log: eventsToLog(s, this.events, null).slice(-LOG_SHOW),
      endCountdown: null,
      resumeWaiting: null,
    };
    const p = viewer ? s.players[viewer] : undefined;
    if (!viewer || !p) return { stateVersion: this.stateVersion, publicView };
    const d = s.duel;
    const verdict =
      d && this.adjudicator() === viewer
        ? { duelId: d.duelId, attackerId: d.attackerId, defenderId: d.defenderId }
        : null;
    const privateView: PrivateView = {
      playerId: viewer,
      seatIndex: p.seatIndex,
      isHost: p.isHost,
      ...toPrivateGamePart(s, viewer),
      log: eventsToLog(s, this.events, viewer).slice(-LOG_SHOW),
      host: p.isHost
        ? {
            joinRequests: [],
            duelVerdict: verdict,
            seatStatus: s.turnOrder.map((id) => ({
              seatIndex: s.players[id]?.seatIndex ?? 0,
              playerId: id,
              nickname: s.players[id]?.nickname ?? id,
              connected: seats[id]?.connected ?? false,
              bot: seats[id]?.bot ?? false,
            })),
          }
        : null,
      duelVerdict: verdict,
      undoRequest:
        this.undoRequest?.responderId === viewer
          ? { requestId: this.undoRequest.requestId, actionText: this.undoRequest.actionText }
          : null,
    };
    return { stateVersion: this.stateVersion, publicView, privateView };
  }

  /** 對單一連線送投影（重連、入座時）；送前一律做外洩檢查 */
  sendTo(v: Viewer): void {
    const msg = this.view(v.viewer);
    const leaks = findLeaks(this.state, msg, v.viewer);
    if (leaks.length > 0) {
      this.leaks += 1;
      const text = `投影外洩（${v.viewer ?? '公開'}）：${leaks.join('；')}`;
      if (this.opts.strictLeaks) throw new Error(text);
      this.opts.log?.(text);
      return;
    }
    v.send(msg);
  }

  broadcast(): void {
    for (const v of this.opts.viewers()) this.sendTo(v);
  }

  /** 待決的決策換了就重新計時；到期送引擎的逾時動作（SC-20：以 decisionId 判斷是否過期） */
  private armTimer(): void {
    const p = this.state.pending;
    const id = p?.kind === 'DECISION' ? p.request.decisionId : null;
    if (id === this.timerFor) return;
    this.stop();
    if (!id) return;
    this.timerFor = id;
    const ms = this.opts.decisionTimeoutMs ?? this.state.houseRules.decisionTimeoutSec * 1000;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.timerFor = null;
      this.dispatch({ type: 'TIMEOUT', decisionId: id });
    }, ms);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.timerFor = null;
  }
}
