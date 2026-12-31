/**
 * 跨局資料（任務 P2-17，規格書 §13.7）：玩家資料、戰績、房規預設，存在 data/tavern.db。
 * 只有 storage 模組可以碰 SQLite；Node 22 的 node:sqlite 會印 ExperimentalWarning，屬預期。
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { HouseRulesConfig, PlayerRecordSummary } from '@tavern/protocol';
import { MIGRATIONS, type Migration } from './migrations/index.ts';

/** 一局結束時每位玩家的一列戰績 */
export interface ResultPlayer {
  profileId: string;
  nickname: string;
  seatIndex: number;
  roleId: string;
  won: boolean;
  rank: number;
  finalScore: number;
  hp: number;
  crystals: number;
  taverns: number;
  deaths: number;
  blackouts: number;
  drinks: number;
  duelsWon: number;
  duelsLost: number;
  autoPiloted: boolean;
}

export interface GameResultRow {
  gameId: string;
  startedAt: number;
  endedAt: number;
  victoryType: string;
  durationMs: number;
  houseRules: HouseRulesConfig;
  players: ResultPlayer[];
}

const LAST_PRESET = '上次';
const RECENT = 10;

/** 依序執行尚未套用的遷移；有舊資料要遷移時先備份 tavern.db.bak */
export function migrate(
  db: DatabaseSync,
  file: string | null,
  list: Migration[] = MIGRATIONS,
): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT version FROM schema_version').get() as
    { version: number } | undefined;
  const current = row?.version ?? 0;
  const todo = list.filter((m) => m.version > current).sort((a, b) => a.version - b.version);
  if (todo.length === 0) return;
  if (current > 0 && file) copyFileSync(file, `${file}.bak`);
  db.exec('BEGIN');
  try {
    for (const m of todo) db.exec(m.sql);
    const latest = todo.at(-1)?.version ?? current;
    db.exec('DELETE FROM schema_version');
    db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(latest);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export class RecordsDb {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    const file = join(dataDir, 'tavern.db');
    const fresh = !existsSync(file);
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA foreign_keys = ON');
    migrate(this.db, fresh ? null : file);
  }

  close(): void {
    this.db.close();
  }

  schemaVersion(): number {
    const row = this.db.prepare('SELECT version FROM schema_version').get() as { version: number };
    return row.version;
  }

  /** 入座時記下玩家資料（沒有就建立） */
  touchProfile(profileId: string, nickname: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO player_profiles (profile_id, nickname, created_at, last_seen_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET nickname = excluded.nickname, last_seen_at = excluded.last_seen_at`,
      )
      .run(profileId, nickname, now, now);
  }

  /** 遊戲結束時一次寫入（§13.7）；同一局重複寫入時忽略 */
  writeResult(r: GameResultRow): void {
    const exists = this.db.prepare('SELECT 1 FROM game_results WHERE game_id = ?').get(r.gameId);
    if (exists) return;
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('INSERT INTO game_results VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(
          r.gameId,
          r.startedAt,
          r.endedAt,
          r.players.length,
          r.victoryType,
          r.durationMs,
          JSON.stringify(r.houseRules),
        );
      const ins = this.db.prepare(
        'INSERT INTO game_result_players VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const p of r.players) {
        this.touchProfile(p.profileId, p.nickname, r.endedAt);
        this.db
          .prepare('UPDATE player_profiles SET last_role_id = ? WHERE profile_id = ?')
          .run(p.roleId, p.profileId);
        ins.run(
          r.gameId,
          p.profileId,
          p.seatIndex,
          p.roleId,
          Number(p.won),
          p.rank,
          p.finalScore,
          p.hp,
          p.crystals,
          p.taverns,
          p.deaths,
          p.blackouts,
          p.drinks,
          p.duelsWon,
          p.duelsLost,
          Number(p.autoPiloted),
        );
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /** 我的戰績（S2C_MY_RECORDS）；沒有玩家資料時為 null */
  summary(profileId: string): PlayerRecordSummary | null {
    const prof = this.db
      .prepare('SELECT nickname, pin_hash FROM player_profiles WHERE profile_id = ?')
      .get(profileId) as { nickname: string; pin_hash: string | null } | undefined;
    if (!prof) return null;
    const t = this.db
      .prepare(
        `SELECT COUNT(*) AS games, COALESCE(SUM(won), 0) AS wins, COALESCE(SUM(drinks), 0) AS drinks,
                COALESCE(SUM(duels_won), 0) AS dw, COALESCE(SUM(duels_lost), 0) AS dl
         FROM game_result_players WHERE profile_id = ?`,
      )
      .get(profileId) as { games: number; wins: number; drinks: number; dw: number; dl: number };
    const recent = this.db
      .prepare(
        `SELECT r.game_id AS gameId, r.ended_at AS endedAt, p.rank AS rank,
                r.player_count AS playerCount, r.victory_type AS victoryType, p.role_id AS roleId
         FROM game_result_players p JOIN game_results r ON r.game_id = p.game_id
         WHERE p.profile_id = ? ORDER BY r.ended_at DESC LIMIT ?`,
      )
      .all(profileId, RECENT) as PlayerRecordSummary['recent'];
    return {
      profileId,
      nickname: prof.nickname,
      games: t.games,
      wins: t.wins,
      totalDrinks: t.drinks,
      duelsWon: t.dw,
      duelsLost: t.dl,
      hasPin: prof.pin_hash !== null,
      recent: recent.map((x) => ({ ...x })),
    };
  }

  /** 大螢幕的「戰績與玩家」：最近出現的在前。不帶 profileId——拿到它就能冒用那個人的戰績 */
  board(): { nickname: string; games: number; wins: number; lastSeenAt: number }[] {
    const rows = this.db
      .prepare(
        `SELECT f.nickname AS nickname, COUNT(p.game_id) AS games, COALESCE(SUM(p.won), 0) AS wins,
                f.last_seen_at AS lastSeenAt
         FROM player_profiles f LEFT JOIN game_result_players p ON p.profile_id = f.profile_id
         GROUP BY f.profile_id ORDER BY f.last_seen_at DESC`,
      )
      .all() as { nickname: string; games: number; wins: number; lastSeenAt: number }[];
    return rows.map((r) => ({ ...r }));
  }

  /** 玩家刪除自己的玩家資料與戰績（C2S_DELETE_MY_RECORDS） */
  deleteProfile(profileId: string): boolean {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM game_result_players WHERE profile_id = ?').run(profileId);
      const r = this.db.prepare('DELETE FROM player_profiles WHERE profile_id = ?').run(profileId);
      this.db.exec('COMMIT');
      return Number(r.changes) > 0;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /** 房主清除全部戰績與玩家資料（房規預設保留） */
  clearAll(): void {
    this.db.exec(
      'BEGIN; DELETE FROM game_result_players; DELETE FROM game_results; DELETE FROM player_profiles; COMMIT;',
    );
  }

  profile(profileId: string): { nickname: string; pinHash: string | null } | null {
    const row = this.db
      .prepare('SELECT nickname, pin_hash AS pinHash FROM player_profiles WHERE profile_id = ?')
      .get(profileId) as { nickname: string; pinHash: string | null } | undefined;
    return row ? { ...row } : null;
  }

  /** 有設戰績 PIN 的玩家資料（換手機時自選用） */
  pinned(): { profileId: string; nickname: string; lastSeenAt: number }[] {
    const rows = this.db
      .prepare(
        `SELECT profile_id AS profileId, nickname, last_seen_at AS lastSeenAt
         FROM player_profiles WHERE pin_hash IS NOT NULL ORDER BY last_seen_at DESC`,
      )
      .all() as { profileId: string; nickname: string; lastSeenAt: number }[];
    return rows.map((r) => ({ ...r }));
  }

  setPin(profileId: string, pinHash: string): boolean {
    const r = this.db
      .prepare('UPDATE player_profiles SET pin_hash = ? WHERE profile_id = ?')
      .run(pinHash, profileId);
    return Number(r.changes) > 0;
  }

  /** 把 from 的戰績併入 to 並刪除 from；兩邊都有的那一局只留 to 的。回傳併入的局數 */
  merge(from: string, to: string): number {
    this.db.exec('BEGIN');
    try {
      const moved = this.db
        .prepare('UPDATE OR IGNORE game_result_players SET profile_id = ? WHERE profile_id = ?')
        .run(to, from);
      this.db.prepare('DELETE FROM game_result_players WHERE profile_id = ?').run(from);
      this.db.prepare('DELETE FROM player_profiles WHERE profile_id = ?').run(from);
      this.db.exec('COMMIT');
      return Number(moved.changes);
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  saveLastHouseRules(rules: HouseRulesConfig, now: number): void {
    this.db
      .prepare(
        `INSERT INTO house_rule_presets (name, rules, last_used_at) VALUES (?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET rules = excluded.rules, last_used_at = excluded.last_used_at`,
      )
      .run(LAST_PRESET, JSON.stringify(rules), now);
  }

  lastHouseRules(): unknown {
    const row = this.db
      .prepare('SELECT rules FROM house_rule_presets WHERE name = ?')
      .get(LAST_PRESET) as { rules: string } | undefined;
    return row ? (JSON.parse(row.rules) as unknown) : null;
  }
}
