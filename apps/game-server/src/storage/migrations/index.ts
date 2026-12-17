/**
 * tavern.db 結構遷移（規格書 §13.7）。版本 N 的腳本把結構從 N-1 升到 N；只能往後加，不改舊腳本。
 */
export interface Migration {
  version: number;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE player_profiles (
        profile_id TEXT PRIMARY KEY,
        nickname TEXT NOT NULL,
        last_role_id TEXT,
        pin_hash TEXT,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      );
      CREATE TABLE game_results (
        game_id TEXT PRIMARY KEY,
        started_at INTEGER NOT NULL,
        ended_at INTEGER NOT NULL,
        player_count INTEGER NOT NULL,
        victory_type TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        house_rules TEXT NOT NULL
      );
      CREATE TABLE game_result_players (
        game_id TEXT NOT NULL REFERENCES game_results(game_id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL,
        seat_index INTEGER NOT NULL,
        role_id TEXT NOT NULL,
        won INTEGER NOT NULL,
        rank INTEGER NOT NULL,
        final_score INTEGER NOT NULL,
        hp INTEGER NOT NULL,
        crystals INTEGER NOT NULL,
        taverns INTEGER NOT NULL,
        deaths INTEGER NOT NULL,
        blackouts INTEGER NOT NULL,
        drinks INTEGER NOT NULL,
        duels_won INTEGER NOT NULL,
        duels_lost INTEGER NOT NULL,
        auto_piloted INTEGER NOT NULL,
        PRIMARY KEY (game_id, profile_id)
      );
      CREATE INDEX game_result_players_profile ON game_result_players(profile_id);
      CREATE TABLE house_rule_presets (
        name TEXT PRIMARY KEY,
        rules TEXT NOT NULL,
        last_used_at INTEGER NOT NULL
      );
    `,
  },
];
