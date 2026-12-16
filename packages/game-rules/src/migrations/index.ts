/**
 * 狀態遷移框架（規格書 §13.10）：
 * 讀取舊版 GameState 時依序套用 vN → vN+1 遷移函式至最新版本。
 * 所有遷移函式必須為純函式，不得依賴 Date.now()、Math.random() 或 I/O。
 */
import { checkInvariants } from '../invariants.ts';
import type { GameState } from '../state/types.ts';

export const CURRENT_SCHEMA_VERSION = 3 as const;

export type MigrationFn = (state: Record<string, unknown>) => Record<string, unknown>;

export type MigrationResult =
  { ok: true; state: GameState; migratedFrom: number | null } | { ok: false; reason: string };

/**
 * 正式環境的遷移表：vN → vN+1。
 * v3 為首個有存檔樣本的版本；未來升版時在此補上 3: migrateV3ToV4 等。
 */
export const DEFAULT_MIGRATIONS: Readonly<Record<number, MigrationFn>> = {};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

const DECK_KEYS = [
  'minor',
  'minorDiscard',
  'major',
  'majorDiscard',
  'item',
  'itemDiscard',
  'blackMarket',
] as const;

function validateGameStateFields(value: Record<string, unknown>): string | null {
  if (value['schemaVersion'] !== CURRENT_SCHEMA_VERSION) {
    return `schemaVersion 應為 ${CURRENT_SCHEMA_VERSION}`;
  }
  if (typeof value['gameId'] !== 'string' || value['gameId'].length === 0) {
    return '缺少有效的 gameId';
  }
  if (value['phase'] !== 'IN_TURN' && value['phase'] !== 'GAME_OVER') {
    return '無效的 phase';
  }
  if (typeof value['turnStep'] !== 'string') {
    return '缺少 turnStep';
  }
  const rng = value['rng'];
  if (
    !isRecord(rng) ||
    rng['algo'] !== 'sfc32' ||
    !Array.isArray(rng['s']) ||
    rng['s'].length !== 4 ||
    !rng['s'].every((n) => typeof n === 'number')
  ) {
    return '缺少或無效的 rng';
  }
  if (typeof value['playerCount'] !== 'number' || !Array.isArray(value['turnOrder'])) {
    return '缺少 playerCount 或 turnOrder';
  }
  if (typeof value['startingPlayerId'] !== 'string' || typeof value['turnOwnerId'] !== 'string') {
    return '缺少 startingPlayerId 或 turnOwnerId';
  }
  if (typeof value['isFinalRound'] !== 'boolean') {
    return '缺少 isFinalRound';
  }
  const moon = value['moon'];
  if (!isRecord(moon) || typeof moon['position'] !== 'number' || typeof moon['max'] !== 'number') {
    return '缺少或無效的 moon';
  }
  const constellations = value['constellations'];
  if (
    !isRecord(constellations) ||
    !isStringArray(constellations['deck']) ||
    !isStringArray(constellations['revealed']) ||
    typeof constellations['active'] !== 'string'
  ) {
    return '缺少或無效的 constellations';
  }
  const players = value['players'];
  if (!isRecord(players) || Object.keys(players).length === 0) {
    return '缺少或無效的 players';
  }
  for (const player of Object.values(players)) {
    if (
      !isRecord(player) ||
      typeof player['id'] !== 'string' ||
      typeof player['tileId'] !== 'number' ||
      typeof player['hp'] !== 'number' ||
      typeof player['maxHp'] !== 'number' ||
      typeof player['drunkenness'] !== 'number' ||
      typeof player['crystals'] !== 'number' ||
      typeof player['soulFire'] !== 'number' ||
      typeof player['isGhost'] !== 'boolean'
    ) {
      return 'players 資料結構損毀';
    }
  }
  if (!isRecord(value['taverns']) || !Array.isArray(value['traps'])) {
    return '缺少 taverns 或 traps';
  }
  if (
    !isRecord(value['tarot']) ||
    !isRecord(value['items']) ||
    !isRecord(value['relics']) ||
    !isRecord(value['zones'])
  ) {
    return '缺少卡牌或區域資料（tarot/items/relics/zones）';
  }
  const decks = value['decks'];
  if (!isRecord(decks) || !DECK_KEYS.every((k) => isStringArray(decks[k]))) {
    return '缺少或無效的 decks';
  }
  const turn = value['turn'];
  if (!isRecord(turn) || typeof turn['chainUsed'] !== 'number') {
    return '缺少或無效的 turn';
  }
  if (
    !isRecord(value['stats']) ||
    !isRecord(value['houseRules']) ||
    !isRecord(value['reactionPrefs']) ||
    !isRecord(value['seq'])
  ) {
    return '缺少 stats、houseRules、reactionPrefs 或 seq';
  }
  return null;
}

function isValidGameState(value: unknown): value is GameState {
  return isRecord(value) && validateGameStateFields(value) === null;
}

function clonePlainObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = clonePlainValue(v);
  }
  return out;
}

function clonePlainValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => clonePlainValue(item));
  }
  if (isRecord(value)) {
    return clonePlainObject(value);
  }
  return value;
}

/**
 * 將未知來源的存檔狀態遷移至目前版本。
 * - 目前版本（v3）：驗證通過後回傳 `{ ok: true, state, migratedFrom: null }`
 * - 舊版本：依序執行 `vN → vN+1` 遷移函式，回傳 `{ ok: true, state, migratedFrom: 原始版本 }`
 * - 較新版本、未知版本或損毀資料：回傳 `{ ok: false, reason }`，不丟出例外
 */
export function migrateState(
  raw: unknown,
  migrations: Readonly<Record<number, MigrationFn>> = DEFAULT_MIGRATIONS,
): MigrationResult {
  if (!isRecord(raw)) {
    return { ok: false, reason: '存檔資料損毀：根節點必須為物件' };
  }

  const rawVersion = raw['schemaVersion'];
  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 1) {
    return { ok: false, reason: '存檔資料損毀：缺少有效的 schemaVersion' };
  }

  if (rawVersion > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      reason: `存檔來自較新版本（v${rawVersion}），目前僅支援至 v${CURRENT_SCHEMA_VERSION}`,
    };
  }

  let current: Record<string, unknown> = clonePlainObject(raw);
  let version = rawVersion;

  while (version < CURRENT_SCHEMA_VERSION) {
    const step = migrations[version];
    if (!step) {
      return {
        ok: false,
        reason: `無法從 v${rawVersion} 遷移：缺少 v${version}→v${version + 1} 的遷移函式`,
      };
    }
    const next = step(current);
    if (!isRecord(next) || next['schemaVersion'] !== version + 1) {
      return {
        ok: false,
        reason: `v${version}→v${version + 1} 遷移結果無效`,
      };
    }
    current = next;
    version += 1;
  }

  const shapeError = validateGameStateFields(current);
  if (shapeError !== null || !isValidGameState(current)) {
    return {
      ok: false,
      reason: `存檔資料損毀：${shapeError ?? '結構驗證失敗'}`,
    };
  }

  const invariantErrors = checkInvariants(current);
  if (invariantErrors.length > 0) {
    return {
      ok: false,
      reason: `存檔狀態違反不變量：${invariantErrors[0] ?? '未知錯誤'}`,
    };
  }

  return {
    ok: true,
    state: current,
    migratedFrom: rawVersion === CURRENT_SCHEMA_VERSION ? null : rawVersion,
  };
}
