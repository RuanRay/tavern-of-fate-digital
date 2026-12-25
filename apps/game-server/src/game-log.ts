/**
 * 遊戲事件紀錄（任務 P2-21，規格書 §12.6）。
 * 文字一律由引擎的 eventsToLog 產生；這裡只負責分成公開與各玩家的私有紀錄。
 * 整局都留在記憶體（供「整局紀錄」查詢），投影只帶最近 50 筆。
 */
import { eventsToLog, type GameEvent, type GameState } from '@tavern/game-rules';
import type { LogEntry } from '@tavern/protocol';

/** 投影帶出的筆數（§12.6） */
export const LOG_SHOW = 50;

export class GameLog {
  private pub: LogEntry[] = [];
  private priv = new Map<string, LogEntry[]>();
  /** 最近一次 add 產生的第一個序號（撤銷時移除 ≥ 此序號的紀錄） */
  private lastFrom: number | null = null;

  /** 加入一個動作產生的事件；s 為動作後的狀態（產生文字用） */
  add(s: GameState, events: GameEvent[]): void {
    const pub = eventsToLog(s, events, null);
    const seen = new Set(pub.map((e) => e.seq));
    this.pub.push(...pub);
    for (const id of s.turnOrder) {
      const mine = eventsToLog(s, events, id).filter((e) => !seen.has(e.seq));
      if (mine.length > 0) this.priv.set(id, [...(this.priv.get(id) ?? []), ...mine]);
    }
    this.lastFrom = events.length > 0 ? Math.min(...events.map((e) => e.seq)) : null;
  }

  /** 伺服器自己的公開提示；序號取半格，不會和引擎事件重複 */
  note(afterSeq: number, text: string): void {
    this.pub.push({ seq: afterSeq + 0.5, text, tone: 'INFO' });
  }

  /** 撤銷上一步：拿掉那個動作產生的紀錄 */
  dropLast(): void {
    const from = this.lastFrom;
    this.lastFrom = null;
    if (from === null) return;
    this.pub = this.pub.filter((e) => e.seq < from);
    for (const [id, list] of this.priv)
      this.priv.set(
        id,
        list.filter((e) => e.seq < from),
      );
  }

  publicLog(): LogEntry[] {
    return this.pub.slice(-LOG_SHOW);
  }

  /** 只含本人的私有紀錄；客戶端以 seq 與公開紀錄合併 */
  privateLog(playerId: string): LogEntry[] {
    return (this.priv.get(playerId) ?? []).slice(-LOG_SHOW);
  }

  /** 整局紀錄，依 seq 由舊到新；viewer 為 null 時只有公開。before：只取此序號之前的 */
  fullLog(viewer: string | null, before = Infinity): LogEntry[] {
    const mine = viewer ? (this.priv.get(viewer) ?? []) : [];
    return [...this.pub, ...mine].filter((e) => e.seq < before).sort((a, b) => a.seq - b.seq);
  }
}
