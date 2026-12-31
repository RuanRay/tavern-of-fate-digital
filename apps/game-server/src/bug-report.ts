/** 一鍵回報問題（任務 P2-23，規格書 §15.4）。種子只寫進主機的報告資料夾，不送任何連線。 */
import { ENGINE_VERSION, type GameState } from '@tavern/game-rules';
import type { C2SPayload, CommandResult } from '@tavern/protocol';
import { recentLogs } from './log-buffer.ts';
import type { Room } from './room.ts';
import { APP_VERSION } from './saves.ts';
import type { Storage } from './storage/index.ts';

/** 等大螢幕回傳截圖的時間（§15.4 第 2 點）；沒有顯示卡的電腦播演出時 3 秒回不來 */
export const SNAPSHOT_WAIT_MS = 10_000;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

export interface DeviceInfo {
  role: string;
  playerId: string | null;
  connected: boolean;
  userAgent: string;
}

export interface BugReportDeps {
  room: Room;
  storage: Storage | null;
  now: () => number;
  devices: () => DeviceInfo[];
  requestScreenshot: (reportId: string) => void;
}

const OK: CommandResult = { ok: true, stateVersion: 0 };
const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });

/** base64（可帶 data URL 開頭）→ PNG；不是 PNG 回 null */
function decodePng(data: string): Buffer | null {
  const png = Buffer.from(data.replace(/^data:image\/png;base64,/, ''), 'base64');
  return png.subarray(0, 4).equals(PNG_MAGIC) ? png : null;
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\./, '-');

export class BugReports {
  /** 正在等大螢幕截圖的那一份報告；同時間只收一份，也避免連按灌爆磁碟 */
  private pending: { reportId: string; until: number } | null = null;

  constructor(private readonly deps: BugReportDeps) {}

  report(playerId: string | null, p: C2SPayload<'C2S_BUG_REPORT'>): CommandResult {
    const { room, storage, now } = this.deps;
    const seat = playerId ? room.byPlayerId(playerId) : undefined;
    const game = room.game;
    if (!seat || !game) return invalid('遊戲中的玩家才能回報問題');
    if (!storage) return invalid('伺服器沒有設定資料目錄');
    const at = now();
    if (this.pending && at < this.pending.until) return invalid('上一份回報還在處理中');
    const state: GameState = game.state;
    const reportId = `${stamp(at)}-${state.gameId}`;
    const own = p.screenshotPng ? decodePng(p.screenshotPng) : null;
    const written = storage.writeReport(state.gameId, reportId, {
      report: {
        createdAt: at,
        description: p.description,
        reporter: { playerId: seat.playerId, nickname: seat.nickname, seat: seat.seatIndex },
        appVersion: APP_VERSION,
        engineVersion: ENGINE_VERSION,
        screenshots: { mobile: own ? 'OK' : 'MISSING', screen: 'MISSING' },
      },
      snapshot: { state, stateVersion: game.stateVersion },
      events: game.allLogs(),
      logs: recentLogs(),
      devices: this.deps.devices(),
    });
    if (!written) return invalid('無法寫入回報，請檢查磁碟空間');
    if (own) storage.writeReportImage(reportId, 'mobile', own);
    this.pending = { reportId, until: at + SNAPSHOT_WAIT_MS };
    this.deps.requestScreenshot(reportId);
    return OK;
  }

  screenshot(p: C2SPayload<'C2S_SCREEN_SNAPSHOT'>): CommandResult {
    const pending = this.pending;
    if (pending?.reportId !== p.reportId || this.deps.now() > pending.until)
      return invalid('沒有等待中的回報');
    const png = decodePng(p.screenshotPng);
    if (!png) return invalid('截圖格式錯誤');
    this.pending = null;
    this.deps.storage?.writeReportImage(p.reportId, 'screen', png);
    return OK;
  }
}
