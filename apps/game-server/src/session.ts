/**
 * 一局遊戲（任務 P2-02，規格書 §4.3～§4.5、§13.4）。
 * GameSession 持有 GameState 與 stateVersion；唯一改狀態的入口是 dispatch(action)。
 * 計時器與時間只存在這一層，引擎本身不計時。
 */
import {
  applyAction,
  duelAdjudicator,
  findLeaks,
  publicEvents,
  toPrivateGamePart,
  toPublicGameView,
  type EngineAction,
  type GameEvent,
  type GameState,
  type SeatRuntime,
} from '@tavern/game-rules';
import type {
  CommandResult,
  GameResult,
  LogEntry,
  Notice,
  PrivateView,
  PublicGameView,
  PublicView,
  VisualAction,
} from '@tavern/protocol';
import { botAction } from './bot-driver.ts';
import { Countdown } from './countdown.ts';
import { casinoOf, duelStakes, nextPlayerOf, roundOf, withPrices } from './public-status.ts';
import { GameLog } from './game-log.ts';
import { buildScript } from './scripts/build-script.ts';
import { UndoHistory } from './undo-history.ts';

/** 暫停後繼續時，每個倒數至少補回的時間（§13.8） */
export const RESUME_MIN_MS = 10_000;
/** 提前結束的取消倒數（§13.9） */
export const END_COUNTDOWN_MS = 10_000;

/** 暫停狀態（§13.8）：寫進存檔 meta */
export interface PauseInfo {
  paused: boolean;
  /** 這次暫停的開始時間；未暫停時為 null */
  pausedAt: number | null;
  /** 之前累計的暫停時間（本局時間扣除，§13.12） */
  pausedMs: number;
}

export interface ViewMsg {
  stateVersion: number;
  publicView: PublicView;
  privateView?: PrivateView;
}

/** 一條要收投影的連線：viewer 為 null 表示只看公開資料（大螢幕、未入座的手機） */
export interface Viewer {
  viewer: string | null;
  /** 大螢幕：演出期間照常收投影（其他連線要等演出播完） */
  screen?: boolean;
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
  /** 伺服器公告（公開投影帶出）與新增公告 */
  notices?: () => Notice[];
  notify?: (kind: Notice['kind'], text: string) => void;
  /** 沒有在線的非當事人可裁決時，等多久由伺服器擲 D8（§10.4，預設 30 秒） */
  verdictWaitMs?: number;
  /** 單方回報後等多久交給裁決者（預設 60 秒） */
  reportWaitMs?: number;
  /** 等房主回覆的中途加入申請（房主面板用） */
  /** 目前離線的玩家與斷線時間 */
  offlineSince?: (playerId: string) => number | undefined;
  joinRequests?: () => { requestId: string; nickname: string; expiresAt: number }[];
  /** 存檔狀況（§13.7） */
  storageWarning?: () => PublicView['storageWarning'];
  /** 回合換人後通知（中途加入的時機，§13.11） */
  onTurnEnd?: () => void;
  /** 代行座位行動前的停頓，讓全桌看得清楚（預設 1 秒） */
  botDelayMs?: number;
  /** 撤銷請求等動作者回覆多久，逾時視為拒絕（預設 30 秒） */
  undoTimeoutMs?: number;
  /** 以暫停狀態開始（還原存檔後一律暫停，§13.8）；pausedMs 為之前累計的暫停時間 */
  startPaused?: { pausedMs: number };
  /** 暫停或繼續時通知（寫進存檔 meta） */
  onPause?: (pause: PauseInfo) => void;
  /** 送演出腳本給大螢幕；回傳是否有在線的大螢幕收到（沒有就不等待） */
  sendScript?: (msg: { scriptId: string; actions: VisualAction[] }) => boolean;
  /** 等大螢幕 C2S_SCRIPT_ACK 的上限（§11.4，預設 25 秒） */
  scriptAckMs?: number;
  /** 進入 GAME_OVER 時通知（送 S2C_GAME_OVER） */
  onGameOver?: (result: GameResult) => void;
  /** 提前結束倒數長度；測試可縮短 */
  endCountdownMs?: number;
  /** 從舊版存檔遷移而來：遷移後的第一步不能撤銷（§13.10） */
  migrated?: boolean;
  /** 撤銷後通知存檔（移除最後一筆動作紀錄並重存快照） */
  onUndo?: (state: GameState, version: number) => void;
  /** 還原存檔時從這個版本接續 */
  stateVersion?: number;
  /** 每次狀態成功改變後呼叫（存檔用）；在送投影之前 */
  onCommit?: (
    prev: GameState,
    action: EngineAction,
    next: GameState,
    version: number,
    events: GameEvent[],
  ) => void;
  /** 接續存檔時，之前每個動作產生的事件（重建紀錄，§12.6） */
  pastEvents?: GameEvent[][];
  /** 投影函式；只有外洩測試會替換 */
  project?: (s: GameSession, viewer: string | null) => ViewMsg;
  log?: (msg: string) => void;
}

/** 正常時整個欄位省略 */
export const warningField = (storageWarning: PublicView['storageWarning']) =>
  storageWarning ? { storageWarning } : {};

export class GameSession {
  state: GameState;
  stateVersion = 0;
  /** 暫停本身由 P2-20 實作；這裡只負責暫停時拒絕動作 */
  paused = false;
  leaks = 0;
  private readonly log = new GameLog();
  private readonly decisionTimer: Countdown;
  private timerFor: string | null = null;
  private decisionMs = 0;
  private readonly undoTimer: Countdown;
  private readonly endTimer: Countdown;
  /** 暫停累計時間與這次暫停的開始時間（本局時間扣除，§13.12） */
  private pausedMs = 0;
  private pausedAt: number | null = null;
  private pausedBy: string | null = null;
  /** 戰績已寫入（§13.7）；由寫入的人設定 */
  recordsSaved = false;
  /** 進入 GAME_OVER 時的本局時鐘，之後結算時間不再增加 */
  private endedClock: number | null = null;
  readonly history: UndoHistory;
  private verdictTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly reportTimer: Countdown;
  private readonly botTimer: Countdown;
  /** 播放中的演出：期間手機的投影延後，等 ACK 或逾時（§11.4） */
  private holdScript: string | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  /** 演出中尚未揭曉的第一個事件序號：手機查整局紀錄時不含（§12.6 演出同步） */
  private heldFrom = Infinity;
  private scriptSeq = 0;
  /** 玩家的暫停請求（§13.8）：每人只留最新一筆，房主暫停或繼續後清空 */
  private pauseRequests: { playerId: string; nickname: string; at: number }[] = [];
  /** 等待動作者（或房主）同意的撤銷請求 */
  undoRequest: { requestId: string; responderId: string; actionText: string } | null = null;

  constructor(
    state: GameState,
    private readonly opts: SessionOptions,
  ) {
    this.state = state;
    this.stateVersion = opts.stateVersion ?? 0;
    this.history = new UndoHistory(state, opts.migrated ?? false);
    for (const ev of opts.pastEvents ?? []) this.log.add(state, ev);
    if (opts.migrated) this.log.note(state.seq.event, '此存檔來自舊版本，將從最近的回合開始繼續');
    this.decisionTimer = new Countdown(opts.now);
    this.undoTimer = new Countdown(opts.now);
    this.endTimer = new Countdown(opts.now);
    this.reportTimer = new Countdown(opts.now);
    this.botTimer = new Countdown(opts.now);
    if (opts.startPaused) {
      this.paused = true;
      this.pausedAt = opts.now();
      this.pausedMs = opts.startPaused.pausedMs;
    }
  }

  /** 開局後第一次送投影並開始計時 */
  start(): void {
    this.armTimer();
    this.broadcast();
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
    this.opts.onCommit?.(prev, action, r.state, this.stateVersion, r.events);
    this.history.record(prev, action, r.state);
    if (prev.phase !== 'GAME_OVER' && r.state.phase === 'GAME_OVER') {
      this.endedClock = this.gameClock();
      this.endTimer.clear();
    }
    // 改道具偏好不是遊戲動作：不作廢撤銷請求，也沒有紀錄與演出
    if (action.type !== 'SET_REACTION_PREFS') {
      this.undoRequest = null; // 有新動作，舊的撤銷請求作廢
      this.log.add(r.state, r.events);
      this.playScript(r.events);
    }
    this.armTimer(); // 先計時再送投影，投影才帶得到新決策的到期時間
    this.broadcast();
    if (this.endedClock !== null && prev.phase !== 'GAME_OVER') {
      const result = this.view(null).publicView.game?.result;
      if (result) this.opts.onGameOver?.(result);
    }
    if (prev.turnOwnerId !== r.state.turnOwnerId && action.type !== 'PLAYER_JOIN')
      this.opts.onTurnEnd?.();
    return { ok: true, stateVersion: this.stateVersion };
  }

  /** 把公開事件轉成演出送大螢幕；有大螢幕收到時，手機的投影等演出播完（或逾時）才送 */
  private playScript(events: GameEvent[]): void {
    const actions = buildScript(publicEvents(events));
    if (actions.length === 0 || !this.opts.sendScript) return;
    this.scriptSeq += 1;
    const msg = { scriptId: `s${this.stateVersion}-${this.scriptSeq}`, actions };
    if (this.leaked('演出腳本', msg, null)) return;
    if (!this.opts.sendScript(msg)) return;
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdScript = msg.scriptId;
    this.heldFrom = Math.min(this.heldFrom, ...events.map((e) => e.seq));
    this.holdTimer = setTimeout(() => this.releaseScript(), this.ackMs);
  }

  private get ackMs(): number {
    return this.opts.scriptAckMs ?? 25_000;
  }

  /** 大螢幕播完（C2S_SCRIPT_ACK）；只認最新一段演出 */
  ackScript(scriptId: string): void {
    if (scriptId === this.holdScript) this.releaseScript();
  }

  /** 演出結束、逾時或大螢幕離線：把最新投影送給所有連線 */
  releaseScript(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    if (this.holdScript === null) return;
    this.holdScript = null;
    this.heldFrom = Infinity;
    // 決策時間從看得到題目才開始算，不被演出吃掉
    this.clearDecisionTimer();
    this.armTimer();
    this.broadcast();
  }

  /** 扣除暫停時間的時鐘：統計用的「現在」 */
  private gameClock(): number {
    const now = this.opts.now();
    return now - this.pausedMs - (this.pausedAt === null ? 0 : now - this.pausedAt);
  }

  /** 暫停或繼續（§13.8）：凍結所有倒數；繼續時每個倒數至少補回 10 秒 */
  setPaused(paused: boolean, by: string | null = null): void {
    if (paused === this.paused) return;
    const now = this.opts.now();
    this.paused = paused;
    this.pausedBy = paused ? by : null;
    const timers = [this.decisionTimer, this.undoTimer, this.endTimer, this.reportTimer];
    if (paused) {
      this.pausedAt = now;
      for (const t of timers) t.pause();
    } else {
      this.pausedMs += now - (this.pausedAt ?? now);
      this.pausedAt = null;
      for (const t of timers) t.resume(RESUME_MIN_MS);
    }
    this.pauseRequests = [];
    this.opts.onPause?.(this.pauseInfo());
    this.broadcast();
  }

  /** 玩家請求暫停：只通知房主（或暫代者），由他決定（§13.8） */
  requestPause(playerId: string): CommandResult {
    if (this.state.phase === 'GAME_OVER')
      return { ok: false, code: 'INVALID', message: '遊戲已經結束' };
    const nickname = this.state.players[playerId]?.nickname ?? playerId;
    this.pauseRequests = [
      ...this.pauseRequests.filter((r) => r.playerId !== playerId),
      { playerId, nickname, at: this.opts.now() },
    ];
    this.broadcast();
    return { ok: true, stateVersion: this.stateVersion };
  }

  /** 整局紀錄（§12.6）；送出前同樣做外洩檢查，有外洩時回 null */
  fullLog(v: Pick<Viewer, 'viewer' | 'screen'>): LogEntry[] | null {
    const entries = this.log.fullLog(v.viewer, v.screen ? Infinity : this.heldFrom);
    return this.leaked('整局紀錄', entries, v.viewer) ? null : entries;
  }

  /** 外洩檢查：開發與測試直接丟錯，正式環境記錄後回 true（呼叫端不送） */
  private leaked(what: string, payload: unknown, viewer: string | null): boolean {
    const leaks = findLeaks(this.state, payload, viewer);
    if (leaks.length === 0) return false;
    this.leaks += 1;
    const text = `${what}外洩（${viewer ?? '公開'}）：${leaks.join('；')}`;
    if (this.opts.strictLeaks) throw new Error(text);
    this.opts.log?.(text);
    return true;
  }

  /** 整局事件紀錄（公開與各玩家看到的版本）：只給主機端的問題回報（§15.4） */
  allLogs() {
    return {
      public: this.log.fullLog(null),
      byPlayer: Object.fromEntries(this.state.turnOrder.map((id) => [id, this.log.fullLog(id)])),
    };
  }

  /** 扣除暫停的實際遊玩時間（毫秒）；結束後固定 */
  get playedMs(): number {
    return Math.max(0, (this.endedClock ?? this.gameClock()) - this.state.stats.startedAt);
  }

  pauseInfo(): PauseInfo {
    return { paused: this.paused, pausedAt: this.pausedAt, pausedMs: this.pausedMs };
  }

  /** 決策倒數的預計到期時間（暫停中為繼續後的估計）；沒有倒數時為 null */
  get decisionEndsAt(): number | null {
    return this.decisionTimer.endsAt;
  }

  /** 提前結束：開始 10 秒倒數，到期以 SYSTEM 寫入 END_GAME_EARLY（§13.9） */
  startEndCountdown(): CommandResult {
    if (this.state.phase === 'GAME_OVER')
      return { ok: false, code: 'INVALID', message: '遊戲已經結束' };
    if (this.endTimer.endsAt !== null)
      return { ok: false, code: 'INVALID', message: '已經在倒數結束' };
    this.endTimer.start(this.opts.endCountdownMs ?? END_COUNTDOWN_MS, () => {
      this.dispatch({ type: 'END_GAME_EARLY' });
    });
    this.broadcast();
    return { ok: true, stateVersion: this.stateVersion };
  }

  cancelEndCountdown(): CommandResult {
    if (this.endTimer.endsAt === null)
      return { ok: false, code: 'INVALID', message: '沒有進行中的結束倒數' };
    this.endTimer.clear();
    this.broadcast();
    return { ok: true, stateVersion: this.stateVersion };
  }

  /** 撤銷上一步：從快照重播，版本照樣往前（客戶端只認更新的版本） */
  undo(): CommandResult {
    this.state = this.history.rewind();
    this.log.dropLast();
    this.stateVersion += 1;
    this.undoRequest = null;
    this.opts.onUndo?.(this.state, this.stateVersion);
    this.armTimer();
    this.broadcast();
    return { ok: true, stateVersion: this.stateVersion };
  }

  /** 送出（或收回）撤銷請求；動作者逾時未回覆視為拒絕 */
  askUndo(req: GameSession['undoRequest']): void {
    this.undoRequest = req;
    this.undoTimer.clear();
    if (req)
      this.undoTimer.start(this.opts.undoTimeoutMs ?? 30_000, () => {
        if (this.undoRequest?.requestId === req.requestId) this.askUndo(null);
      });
    this.broadcast();
  }

  /**
   * §10.4：需要裁決但沒有任何在線的非當事人（含暫代房主）時，等待後由伺服器擲 D8。
   * 每次送投影時重新判斷（上下線都會觸發 broadcast）。
   */
  private armVerdict(): void {
    const d = this.state.duel;
    const stuck =
      !this.paused &&
      d?.stage === 'VERDICT' &&
      !this.state.turnOrder.some(
        (id) => id !== d.attackerId && id !== d.defenderId && this.isOnline(id),
      );
    if (!stuck || !d) {
      if (this.verdictTimer) clearTimeout(this.verdictTimer);
      this.verdictTimer = null;
      return;
    }
    if (this.verdictTimer) return;
    const { duelId } = d;
    this.verdictTimer = setTimeout(() => {
      this.verdictTimer = null;
      if (this.state.duel?.duelId !== duelId || this.state.duel.stage !== 'VERDICT') return;
      this.opts.notify?.('AUTO_VERDICT', '沒有可裁決的在線玩家，由伺服器擲 D8 決定');
      this.dispatch({ type: 'DUEL_VERDICT', duelId, winner: 'RANDOM' });
    }, this.opts.verdictWaitMs ?? 30_000);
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

  /** 伺服器才知道的公開資料：第幾輪、下一位、賭場跟注、對決獎懲、斷線時間 */
  private withServerInfo(game: PublicGameView): PublicGameView {
    game.round = roundOf(this.state);
    const casino = casinoOf(this.state);
    if (casino) game.casino = casino;
    const next = nextPlayerOf(this.state);
    if (next) game.nextPlayerId = next;
    const stakes = duelStakes(this.state);
    if (game.duel && stakes) game.duel.stakes = stakes;
    for (const p of game.players) {
      const since = p.connected ? undefined : this.opts.offlineSince?.(p.id);
      if (since !== undefined) p.offlineSince = since;
    }
    return this.withDecisionInfo(game);
  }

  /** 公開決策才有倒數與偷看標記：私下決策在投影裡是 FATE_FLOWING，不會走到這裡 */
  private withDecisionInfo(game: PublicGameView): PublicGameView {
    if (game.waiting.kind !== 'DECISION') return game;
    const endsAt = this.decisionTimer.endsAt;
    if (endsAt !== null) game.waiting.deadline = { endsAt, totalMs: this.decisionMs };
    const pending = this.state.pending;
    if (pending?.kind === 'DECISION' && pending.request.peek) game.waiting.peek = true;
    return game;
  }

  /** 該連線看得到的完整投影 */
  view(viewer: string | null): ViewMsg {
    if (this.opts.project) return this.opts.project(this, viewer);
    const s = this.state;
    const seats = this.opts.seats();
    const hostId = this.hostId();
    const joinRequests = this.opts.joinRequests?.() ?? [];
    const publicView: PublicView = {
      phase: s.phase === 'GAME_OVER' ? 'GAME_OVER' : 'IN_GAME',
      paused: this.paused,
      pausedSince: this.pausedAt,
      ...(this.pausedBy === null ? {} : { pausedBy: this.pausedBy }),
      // 申請編號只給房主
      ...(joinRequests.length === 0
        ? {}
        : {
            joinRequests: joinRequests.map(({ nickname, expiresAt }) => ({ nickname, expiresAt })),
          }),
      ...(this.recordsSaved ? { recordsSaved: true } : {}),
      screenOnline: this.opts.viewers().some((v) => v.screen),
      ...warningField(this.opts.storageWarning?.()),
      houseRules: s.houseRules,
      lobby: null,
      game: this.withServerInfo(
        toPublicGameView(s, { seats, hostId, now: this.endedClock ?? this.gameClock() }),
      ),
      log: this.log.publicLog(),
      endCountdown: this.endTimer.endsAt === null ? null : { endsAt: this.endTimer.endsAt },
      resumeWaiting: null,
      notices: this.opts.notices?.() ?? [],
    };
    const p = viewer ? s.players[viewer] : undefined;
    if (!viewer || !p) return { stateVersion: this.stateVersion, publicView };
    const d = s.duel;
    const verdict =
      d && this.adjudicator() === viewer
        ? {
            duelId: d.duelId,
            attackerId: d.attackerId,
            defenderId: d.defenderId,
            reports: {
              attacker: d.reports.attacker ?? null,
              defender: d.reports.defender ?? null,
            },
          }
        : null;
    const part = toPrivateGamePart(s, viewer);
    const privateView: PrivateView = {
      playerId: viewer,
      seatIndex: p.seatIndex,
      // 房主離線超過寬限時間時，暫代者拿到房主的身分與面板（§13.3）
      isHost: viewer === hostId,
      ...part,
      decision: part.decision && {
        ...withPrices(s, part.decision, publicView.game?.blackMarket ?? [], part.items.length),
        endsAt: this.decisionTimer.endsAt,
      },
      log: this.log.privateLog(viewer),
      host:
        viewer === hostId
          ? {
              joinRequests,
              duelVerdict: verdict,
              seatStatus: s.turnOrder.map((id) => ({
                seatIndex: s.players[id]?.seatIndex ?? 0,
                playerId: id,
                nickname: s.players[id]?.nickname ?? id,
                connected: seats[id]?.connected ?? false,
                bot: seats[id]?.bot ?? false,
              })),
              pauseRequests: this.pauseRequests,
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
    if (this.leaked('投影', msg, v.viewer)) return;
    v.send(msg);
  }

  broadcast(): void {
    for (const v of this.opts.viewers()) if (this.holdScript === null || v.screen) this.sendTo(v);
    this.armVerdict();
    this.armReport();
    this.armBot();
  }

  /** §13.5：輪到代行座位就自己行動（暫停中不動，繼續時 broadcast 會重新排） */
  private armBot(): void {
    const next = () => botAction(this.state, (id) => this.opts.seats()[id]?.bot ?? false);
    // 演出播完才行動，否則腳本越排越多，後面的一閃而過
    if (this.paused || this.holdScript !== null || !next()) return this.botTimer.clear();
    if (this.botTimer.endsAt !== null) return;
    this.botTimer.start(this.opts.botDelayMs ?? 1_000, () => {
      const action = next();
      if (action) this.dispatch(action);
    });
  }

  /** §10.4：只有一方回報時，從那次回報起算；到期交給裁決者 */
  private armReport(): void {
    const d = this.state.duel;
    if (d?.stage !== 'REPORT' || !d.reports.attacker === !d.reports.defender) {
      this.reportTimer.clear();
      return;
    }
    if (this.reportTimer.endsAt !== null) return;
    const { duelId } = d;
    this.reportTimer.start(this.opts.reportWaitMs ?? 60_000, () => {
      this.dispatch({ type: 'DUEL_REPORT_TIMEOUT', duelId });
    });
    if (this.paused) this.reportTimer.pause();
  }

  /** 待決的決策換了就重新計時；到期送引擎的逾時動作（SC-20：以 decisionId 判斷是否過期） */
  private armTimer(): void {
    const p = this.state.pending;
    const id = p?.kind === 'DECISION' ? p.request.decisionId : null;
    if (id === this.timerFor) return;
    this.clearDecisionTimer();
    if (!id) return;
    this.timerFor = id;
    const ms = this.opts.decisionTimeoutMs ?? this.state.houseRules.decisionTimeoutSec * 1000;
    this.decisionMs = ms;
    // 演出中手機還看不到題目：先多留演出的時間，播完再重新計時
    const hold = this.holdScript === null ? 0 : this.ackMs;
    this.decisionTimer.start(ms + hold, () => {
      this.timerFor = null;
      this.dispatch({ type: 'TIMEOUT', decisionId: id });
    });
    if (this.paused) this.decisionTimer.pause();
  }

  stop(): void {
    if (this.verdictTimer) clearTimeout(this.verdictTimer);
    this.verdictTimer = null;
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.undoTimer.clear();
    this.endTimer.clear();
    this.reportTimer.clear();
    this.botTimer.clear();
    this.clearDecisionTimer();
  }

  private clearDecisionTimer(): void {
    this.decisionTimer.clear();
    this.timerFor = null;
  }
}
