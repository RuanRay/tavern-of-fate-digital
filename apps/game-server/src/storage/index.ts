/**
 * storage 模組（任務 P2-16，規格書 §13.7）：所有檔案存取集中在這裡。
 *
 * data/
 * ├── saves/<gameId>/   snapshot.json、actions.jsonl、meta.json
 * └── settings.json     存檔保留天數
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { SaveSummary } from '@tavern/protocol';

export type RetentionDays = 30 | 90 | 180 | null;
export const DEFAULT_RETENTION: RetentionDays = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 存檔 ID 來自網路輸入：只接受安全字元，避免路徑穿越 */
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

export interface SaveMeta {
  gameId: string;
  createdAt: number;
  updatedAt: number;
  status: 'IN_PROGRESS' | 'FINISHED';
  players: { nickname: string; roleId: string }[];
  round: number;
}

export interface SaveData {
  meta: SaveMeta;
  snapshot: unknown;
  actions: unknown[];
}

interface Settings {
  retentionDays: RetentionDays;
}

export class Storage {
  private readonly savesDir: string;
  private readonly settingsFile: string;

  /** dataDir 一律由設定取得（resolveDataDir 或測試的暫存目錄） */
  constructor(dataDir: string) {
    this.savesDir = join(dataDir, 'saves');
    this.settingsFile = join(dataDir, 'settings.json');
    mkdirSync(this.savesDir, { recursive: true });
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

  listSaves(): SaveSummary[] {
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
            }
          : {
              saveId: id,
              savedAt: 0,
              createdAt: 0,
              nicknames: [],
              status: 'UNREADABLE',
              reason: '存檔資訊（meta.json）損毀或遺失',
              finished: false,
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
            .map((l): unknown => JSON.parse(l))
        : [];
      return { meta, snapshot, actions };
    } catch {
      return null;
    }
  }

  /** 寫入完整快照；之後的動作紀錄從頭開始累積 */
  writeSnapshot(meta: SaveMeta, snapshot: unknown): void {
    const d = this.dir(meta.gameId);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'snapshot.json'), JSON.stringify(snapshot));
    writeFileSync(join(d, 'actions.jsonl'), '');
    writeFileSync(join(d, 'meta.json'), JSON.stringify(meta));
  }

  appendAction(id: string, entry: unknown, updatedAt: number): void {
    const d = this.dir(id);
    appendFileSync(join(d, 'actions.jsonl'), `${JSON.stringify(entry)}\n`);
    const meta = this.readMeta(id);
    if (meta) writeFileSync(join(d, 'meta.json'), JSON.stringify({ ...meta, updatedAt }));
  }

  /** 刪除存檔；包含進行中的那一局時整批拒絕，回傳錯誤訊息 */
  deleteSaves(ids: string[], activeId: string | null): string | null {
    if (activeId && ids.includes(activeId)) return '進行中的存檔不能刪除';
    if (ids.some((id) => !SAFE_ID.test(id))) return '存檔 ID 不正確';
    for (const id of ids) rmSync(this.dir(id), { recursive: true, force: true });
    return null;
  }

  retention(): RetentionDays {
    try {
      const s = JSON.parse(readFileSync(this.settingsFile, 'utf8')) as Partial<Settings>;
      return s.retentionDays === undefined ? DEFAULT_RETENTION : s.retentionDays;
    } catch {
      return DEFAULT_RETENTION;
    }
  }

  setRetention(days: RetentionDays): void {
    const settings: Settings = { retentionDays: days };
    writeFileSync(this.settingsFile, JSON.stringify(settings));
  }

  /** 啟動清理：刪除最後更新超過保留天數的存檔（只刪 saves/，不動戰績）。回傳刪除的 ID */
  cleanup(now: number, activeId: string | null = null): string[] {
    const days = this.retention();
    if (days === null) return [];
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
