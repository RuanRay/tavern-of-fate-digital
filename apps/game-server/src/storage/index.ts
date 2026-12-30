/**
 * storage 模組（任務 P2-16，規格書 §13.7）：所有檔案存取集中在這裡。
 *
 * data/
 * ├── saves/<gameId>/   snapshot.json、actions.jsonl、meta.json
 * └── settings.json     存檔保留天數
 */
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  AudioSettingsSchema,
  DEFAULT_AUDIO,
  type AudioSettings,
  type SaveSummary,
} from '@tavern/protocol';
import type { Seat } from '../room.ts';
import type { PauseInfo } from '../session.ts';

export type RetentionDays = 30 | 90 | 180 | null;
export const DEFAULT_RETENTION: RetentionDays = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 可用空間低於此值就警告（§13.7） */
const MIN_FREE_BYTES = 200 * 1024 * 1024;
/** 存檔 ID 來自網路輸入：只接受安全字元，避免路徑穿越 */
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

export interface SaveMeta {
  gameId: string;
  createdAt: number;
  updatedAt: number;
  status: 'IN_PROGRESS' | 'FINISHED';
  players: { nickname: string; roleId: string }[];
  round: number;
  /** 舊存檔沒有 */
  moon?: { position: number; max: number };
  appVersion: string;
  engineVersion: string;
  saveFormatVersion: number;
  /** 座位（只有 token 與 PIN 的雜湊），還原後玩家以原手機歸位 */
  seats: Seat[];
  /** 暫停狀態（§13.8）：暫停不是遊戲動作，記在 meta；舊存檔沒有 */
  pause?: PauseInfo;
}

/** 本局時間：到最後一次寫檔（暫停中則到暫停開始）為止，扣掉之前的暫停 */
const playedMs = ({ createdAt, updatedAt, pause }: SaveMeta): number =>
  Math.max(
    0,
    (pause?.paused ? (pause.pausedAt ?? updatedAt) : updatedAt) -
      createdAt -
      (pause?.pausedMs ?? 0),
  );

/** 先寫暫存檔再改名：中途崩潰時舊檔仍完整（§13.1） */
function writeAtomic(file: string, data: string): void {
  writeFileSync(`${file}.tmp`, data);
  renameSync(`${file}.tmp`, file);
}

export interface SaveData {
  meta: SaveMeta;
  snapshot: unknown;
  actions: unknown[];
}

interface Settings {
  retentionDays?: RetentionDays;
  audio?: AudioSettings;
}

/** 讀得懂的紀錄行；斷電或磁碟滿留下的半行丟掉 */
function isJson(line: string): boolean {
  try {
    JSON.parse(line);
    return true;
  } catch {
    return false;
  }
}

export class Storage {
  private readonly savesDir: string;
  private readonly reportsDir: string;
  private readonly settingsFile: string;

  private writeFailed = false;
  /** 上次附加紀錄失敗，檔尾可能留著半行 */
  private torn = false;

  /** dataDir 一律由設定取得（resolveDataDir 或測試的暫存目錄） */
  constructor(
    private readonly dataDir: string,
    private readonly minFreeBytes = MIN_FREE_BYTES,
  ) {
    this.savesDir = join(dataDir, 'saves');
    this.reportsDir = join(dataDir, 'reports');
    this.settingsFile = join(dataDir, 'settings.json');
    mkdirSync(this.savesDir, { recursive: true });
  }

  /** 寫入失敗不丟錯：遊戲照常進行，改由畫面提示（§13.7） */
  private write(fn: () => void): boolean {
    try {
      fn();
      this.writeFailed = false;
    } catch (e) {
      console.error('存檔寫入失敗', e);
      this.writeFailed = true;
    }
    return !this.writeFailed;
  }

  warning(): 'SAVE_FAILED' | 'LOW_DISK' | undefined {
    if (this.writeFailed) return 'SAVE_FAILED';
    try {
      const { bavail, bsize } = statfsSync(this.dataDir);
      return bavail * bsize < this.minFreeBytes ? 'LOW_DISK' : undefined;
    } catch {
      return undefined; // 查不到可用空間不算錯誤
    }
  }

  private dir(id: string): string {
    if (!SAFE_ID.test(id)) throw new Error(`不合法的存檔 ID：${id}`);
    return join(this.savesDir, id);
  }

  private readMeta(id: string): SaveMeta | null {
    try {
      return JSON.parse(readFileSync(join(this.dir(id), 'meta.json'), 'utf8')) as SaveMeta;
    } catch {
      return null;
    }
  }

  /** activeId＝進行中的那一局（不能刪除的那個） */
  listSaves(activeId: string | null = null): SaveSummary[] {
    const out: SaveSummary[] = [];
    for (const id of readdirSync(this.savesDir)) {
      if (!SAFE_ID.test(id)) continue;
      const m = this.readMeta(id);
      out.push(
        m
          ? {
              saveId: id,
              savedAt: m.updatedAt,
              createdAt: m.createdAt,
              nicknames: m.players.map((p) => p.nickname),
              status: 'OK',
              finished: m.status === 'FINISHED',
              active: id === activeId,
              round: m.round,
              playedMs: playedMs(m),
              ...(m.moon ? { moon: m.moon } : {}),
            }
          : {
              saveId: id,
              savedAt: 0,
              createdAt: 0,
              nicknames: [],
              status: 'UNREADABLE',
              reason: '存檔資訊（meta.json）損毀或遺失',
              finished: false,
              active: id === activeId,
              round: 0,
            },
      );
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  readSave(id: string): SaveData | null {
    const meta = this.readMeta(id);
    if (!meta) return null;
    const d = this.dir(id);
    try {
      const snapshot: unknown = JSON.parse(readFileSync(join(d, 'snapshot.json'), 'utf8'));
      const log = join(d, 'actions.jsonl');
      const actions = existsSync(log)
        ? readFileSync(log, 'utf8')
            .split('\n')
            .filter((l) => l.trim() !== '')
            .flatMap((l): unknown[] => {
              // 最後一行可能寫到一半（斷電）：略過讀不懂的行
              try {
                return [JSON.parse(l)];
              } catch {
                return [];
              }
            })
        : [];
      return { meta, snapshot, actions };
    } catch {
      return null;
    }
  }

  /** 寫入完整快照與 meta。動作紀錄不清空：撤銷與重播需要，保留到存檔刪除（§13.7） */
  writeSnapshot(meta: SaveMeta, snapshot: unknown): boolean {
    return this.write(() => {
      const d = this.dir(meta.gameId);
      mkdirSync(d, { recursive: true });
      writeAtomic(join(d, 'snapshot.json'), JSON.stringify(snapshot));
      writeAtomic(join(d, 'meta.json'), JSON.stringify(meta));
    });
  }

  appendAction(id: string, entry: unknown, updatedAt: number): boolean {
    const ok = this.write(() => {
      const d = this.dir(id);
      // 先換行，避免黏在半行後面（空行讀取時會略過）
      const lead = this.torn ? '\n' : '';
      appendFileSync(join(d, 'actions.jsonl'), `${lead}${JSON.stringify(entry)}\n`);
      const meta = this.readMeta(id);
      if (meta) writeAtomic(join(d, 'meta.json'), JSON.stringify({ ...meta, updatedAt }));
    });
    this.torn = !ok;
    return ok;
  }

  /** 暫停或繼續時只更新 meta 的暫停狀態與最後活動時間 */
  writePause(id: string, pause: PauseInfo, updatedAt: number): void {
    const meta = this.readMeta(id);
    if (!meta) return;
    this.write(() =>
      writeAtomic(join(this.dir(id), 'meta.json'), JSON.stringify({ ...meta, pause, updatedAt })),
    );
  }

  /** 撤銷：移除動作紀錄最後一筆（整檔重寫，先寫暫存檔再改名） */
  dropLastAction(id: string): boolean {
    return this.write(() => this.rewriteWithoutLast(id));
  }

  private rewriteWithoutLast(id: string): void {
    const file = join(this.dir(id), 'actions.jsonl');
    if (!existsSync(file)) return;
    const lines = readFileSync(file, 'utf8').split('\n').filter(isJson);
    // 撤銷的是最後一個遊戲動作；之後的道具偏好變更要留著，序號往前補
    const entries = lines.map((l) => JSON.parse(l) as { index: number; action: { type: string } });
    const drop = entries.map((e) => e.action.type !== 'SET_REACTION_PREFS').lastIndexOf(true);
    if (drop < 0) return;
    lines.splice(drop, 1);
    for (let i = drop; i < lines.length; i++) {
      const e = entries[i + 1];
      if (e) lines[i] = JSON.stringify({ ...e, index: e.index - 1 });
    }
    writeAtomic(file, lines.map((l) => `${l}\n`).join(''));
  }

  /** 重播起點：開局（或舊版存檔接續）當下的種子與狀態，只留在主機（§15.4） */
  writeInitial(id: string, initial: { seed: number[] | null; state: unknown; from: number }): void {
    this.write(() => writeAtomic(join(this.dir(id), 'initial.json'), JSON.stringify(initial)));
  }

  hasInitial(id: string): boolean {
    return existsSync(join(this.dir(id), 'initial.json'));
  }

  private report(reportId: string): string {
    if (!SAFE_ID.test(reportId)) throw new Error(`不合法的回報 ID：${reportId}`);
    return join(this.reportsDir, reportId);
  }

  /** 問題回報資料夾；重播起點與動作紀錄從該局存檔複製 */
  writeReport(gameId: string, reportId: string, files: Record<string, unknown>): boolean {
    return this.write(() => {
      const d = this.report(reportId);
      mkdirSync(d, { recursive: true });
      for (const [name, data] of Object.entries(files))
        writeFileSync(join(d, `${name}.json`), JSON.stringify(data, null, 2));
      for (const name of ['initial.json', 'actions.jsonl']) {
        const from = join(this.dir(gameId), name);
        if (existsSync(from)) copyFileSync(from, join(d, name));
      }
    });
  }

  /** 加一張截圖，並在 report.json 標示已取得 */
  writeReportImage(reportId: string, kind: 'mobile' | 'screen', png: Buffer): void {
    this.write(() => {
      const d = this.report(reportId);
      writeFileSync(join(d, `${kind}.png`), png);
      const file = join(d, 'report.json');
      const r = JSON.parse(readFileSync(file, 'utf8')) as { screenshots: Record<string, string> };
      r.screenshots[kind] = 'OK';
      writeAtomic(file, JSON.stringify(r, null, 2));
    });
  }

  /** 回報與存檔適用同一保留天數（§15.4 第 7 點） */
  private cleanupReports(before: number): void {
    if (!existsSync(this.reportsDir)) return;
    for (const id of readdirSync(this.reportsDir)) {
      try {
        const file = join(this.report(id), 'report.json');
        const { createdAt } = JSON.parse(readFileSync(file, 'utf8')) as { createdAt: number };
        if (createdAt < before) rmSync(this.report(id), { recursive: true, force: true });
      } catch {
        // 讀不懂的資料夾不自動刪
      }
    }
  }

  /** 只留序號小於 count 的動作紀錄（舊版存檔接續時，快照之後的動作作廢） */
  truncateActions(id: string, count: number): boolean {
    const file = join(this.dir(id), 'actions.jsonl');
    if (!existsSync(file)) return true;
    return this.write(() => {
      const kept = readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => isJson(l) && (JSON.parse(l) as { index: number }).index < count);
      writeAtomic(file, kept.map((l) => `${l}\n`).join(''));
    });
  }

  /** 刪除存檔；包含進行中的那一局時整批拒絕，回傳錯誤訊息 */
  deleteSaves(ids: string[], activeId: string | null): string | null {
    if (activeId && ids.includes(activeId)) return '進行中的存檔不能刪除';
    if (ids.some((id) => !SAFE_ID.test(id))) return '存檔 ID 不正確';
    for (const id of ids) rmSync(this.dir(id), { recursive: true, force: true });
    return null;
  }

  private settings(): Settings {
    try {
      return JSON.parse(readFileSync(this.settingsFile, 'utf8')) as Settings;
    } catch {
      return {};
    }
  }

  retention(): RetentionDays {
    const days = this.settings().retentionDays;
    return days === undefined ? DEFAULT_RETENTION : days;
  }

  setRetention(days: RetentionDays): void {
    writeAtomic(this.settingsFile, JSON.stringify({ ...this.settings(), retentionDays: days }));
  }

  /** 大螢幕音量（§11.5）：下次開局沿用；舊檔沒有或格式不對時用預設值 */
  audio(): AudioSettings {
    const saved = AudioSettingsSchema.safeParse(this.settings().audio);
    return saved.success ? saved.data : DEFAULT_AUDIO;
  }

  setAudio(audio: AudioSettings): void {
    this.write(() => writeAtomic(this.settingsFile, JSON.stringify({ ...this.settings(), audio })));
  }

  /** 啟動清理：刪除最後更新超過保留天數的存檔（只刪 saves/，不動戰績）。回傳刪除的 ID */
  cleanup(now: number, activeId: string | null = null): string[] {
    const days = this.retention();
    if (days === null) return [];
    this.cleanupReports(now - days * DAY_MS);
    const removed: string[] = [];
    for (const id of readdirSync(this.savesDir)) {
      if (!SAFE_ID.test(id) || id === activeId) continue;
      const m = this.readMeta(id);
      // meta 讀不到的存檔不自動刪，留給房主在清單上手動處理
      if (m && now - m.updatedAt > days * DAY_MS) {
        rmSync(this.dir(id), { recursive: true, force: true });
        removed.push(id);
      }
    }
    return removed;
  }
}
