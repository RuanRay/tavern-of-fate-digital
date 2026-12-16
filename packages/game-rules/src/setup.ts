/** 開局（設計文件「開局準備」、規格書 §6.1 SETUP）與中途加入（§13.11） */
import {
  CONSTELLATIONS,
  ITEMS,
  MAJOR_TAROT,
  MINOR_TAROT,
  RELICS,
  ROLES,
  ROLE_BY_ID,
} from '@tavern/catalog';
import type { HouseRulesConfig, RoleId } from '@tavern/protocol';
import { emit, push, run, type S } from './kernel.ts';
import { isRelicId, moveCard, refillMarket } from './cards-zone.ts';
import { randInt, seedFrom, shuffle } from './rng.ts';
import type { GameState, PlayerId, PlayerState } from './state/types.ts';
import { BOARD, P, alive } from './util.ts';
import { freshTurn, turn } from './ops/turn.ts';

export interface NewPlayer {
  id: PlayerId;
  nickname: string;
  isHost: boolean;
  /** 自選角色（房規 PICK）；未選時從剩下的角色隨機 */
  roleId?: RoleId;
}
export interface NewGameConfig {
  gameId: string;
  /** 4 個 32 位元整數（伺服器以 crypto.getRandomValues 產生） */
  seed: number[];
  players: NewPlayer[];
  houseRules: HouseRulesConfig;
  /** 伺服器時間，只做紀錄 */
  startedAt: number;
}

export const MOON_MAX: Record<number, number> = { 3: 9, 4: 12, 5: 10, 6: 12 };
export const moonMaxFor = (n: number) => MOON_MAX[Math.min(6, Math.max(3, n))] ?? 12;

function newPlayer(
  id: PlayerId,
  nickname: string,
  isHost: boolean,
  roleId: RoleId,
  seatIndex: number,
  crystals: number,
): PlayerState {
  const role = ROLE_BY_ID[roleId];
  return {
    id,
    nickname,
    seatIndex,
    roleId,
    isHost,
    tileId: BOARD.start,
    isGhost: false,
    hp: role.hp,
    maxHp: role.hp,
    drunkenness: 0,
    crystals,
    soulFire: 0,
    ghostActionCount: 0,
    skillUsedThisLap: false,
    bardSongUsesThisLap: 0,
    statuses: [],
    joinedMidgame: false,
  };
}

/** 建立新局並跑到第一個需要玩家操作的時刻 */
export function createGame(cfg: NewGameConfig): GameState {
  const n = cfg.players.length;
  if (n < 3 || n > 6) throw new Error('人數必須是 3～6 人');
  const s = {
    schemaVersion: 3,
    gameId: cfg.gameId,
    rng: { algo: 'sfc32', s: seedFrom(cfg.seed) },
    seq: { decision: 0, duel: 0, dice: 0, event: 0 },
  } as GameState;

  // 角色
  const allRoles = ROLES.map((r) => r.id);
  let roles: RoleId[];
  if (cfg.houseRules.roleMode === 'PICK') {
    const picked = new Set(cfg.players.map((p) => p.roleId).filter((r): r is RoleId => !!r));
    const free = shuffle(
      s,
      allRoles.filter((r) => !picked.has(r)),
    );
    roles = cfg.players.map((p) => p.roleId ?? free.pop() ?? 'TEMPLAR');
  } else roles = shuffle(s, allRoles).slice(0, n);
  // 座位：隨機決定起始玩家與順序
  const order = shuffle(
    s,
    cfg.players.map((_, i) => i),
  );
  s.players = {};
  s.turnOrder = [];
  order.forEach((pi, seat) => {
    const cp = cfg.players[pi];
    const roleId = roles[pi];
    if (!cp || !roleId) return;
    const lastSeats = n === 6 ? [4, 5] : [n - 1];
    const crystals = (lastSeats.includes(seat) ? 5 : 4) + ROLE_BY_ID[roleId].crystalAdjust;
    s.players[cp.id] = newPlayer(cp.id, cp.nickname, cp.isHost, roleId, seat + 1, crystals);
    s.turnOrder.push(cp.id);
  });
  s.playerCount = n;
  s.startingPlayerId = s.turnOrder[0] ?? '';
  s.turnOwnerId = s.startingPlayerId;
  s.phase = 'IN_TURN';
  s.turnStep = 'SETUP';
  s.isFinalRound = false;
  s.eliminationCandidateId = null;
  s.moon = { position: 0, max: moonMaxFor(n) };
  s.taverns = {};
  for (const t of BOARD.taverns) s.taverns[String(t.id)] = { ownerId: null, willProtected: false };
  s.traps = [];
  s.zones = {};
  s.decks = {
    minor: [],
    minorDiscard: [],
    major: [],
    majorDiscard: [],
    item: [],
    itemDiscard: [],
    blackMarket: [],
  };

  // 塔羅：實例 ID 不透露牌面（洗牌後才編號）
  s.tarot = {};
  let tn = 0;
  for (const [deck, list] of [
    ['MINOR', MINOR_TAROT],
    ['MAJOR', MAJOR_TAROT],
  ] as const) {
    for (const tpl of shuffle(
      s,
      list.map((t) => t.templateId),
    )) {
      tn += 1;
      const id = `t${tn}`;
      s.tarot[id] = {
        instanceId: id,
        templateId: tpl,
        orientation: randInt(s, 2) === 0 ? 'UPRIGHT' : 'REVERSED',
        isPublic: false,
      };
      s.zones[id] = { zone: deck === 'MINOR' ? 'MINOR_DECK' : 'MAJOR_DECK' };
      (deck === 'MINOR' ? s.decks.minor : s.decks.major).push(id);
    }
  }
  s.decks.minor = shuffle(s, s.decks.minor);
  s.decks.major = shuffle(s, s.decks.major);

  // 道具 91 張
  s.items = {};
  const tpls: string[] = [];
  for (const it of ITEMS) for (let c = 0; c < it.copies; c++) tpls.push(it.templateId);
  shuffle(s, tpls).forEach((tpl, i) => {
    const id = `i${i + 1}`;
    s.items[id] = { instanceId: id, templateId: tpl };
    s.zones[id] = { zone: 'ITEM_DECK' };
    s.decks.item.push(id);
  });
  // 每人輪流抽 2 張起始道具（牌庫頂＝陣列尾端）
  for (let round = 0; round < 2; round++) {
    for (const pid of s.turnOrder) {
      const top = s.decks.item[s.decks.item.length - 1];
      if (top) moveCard(s, top, { zone: 'HAND_ITEM', playerId: pid });
    }
  }
  // 聖物洗進上半疊
  s.relics = {} as GameState['relics'];
  for (const r of RELICS)
    s.relics[r.id] = { relicId: r.id, escortMode: null, passedTempleCheckpoint: false };
  const half = Math.floor(s.decks.item.length / 2);
  const bottom = s.decks.item.slice(0, half);
  const upper = shuffle(s, [...s.decks.item.slice(half), ...RELICS.map((r) => r.id)]);
  s.decks.item = [...bottom, ...upper];
  for (const r of RELICS) s.zones[r.id] = { zone: 'ITEM_DECK' };
  // 黑市 5 張（聖物也佔名額）
  refillMarket(s);

  // 星座
  const cons = shuffle(
    s,
    CONSTELLATIONS.map((c) => c.id),
  );
  const first = cons.pop() ?? 'ARIES';
  s.constellations = { deck: cons, revealed: [first], active: first };

  s.turn = freshTurn(s.startingPlayerId);
  s.dice = null;
  s.duel = null;
  s.pending = null;
  s.effectStack = [];
  s.stats = {
    startedAt: cfg.startedAt,
    pausedMs: 0,
    actionCount: 0,
    duelCount: 0,
    perPlayer: {},
    partial: false,
  };
  for (const pid of s.turnOrder)
    s.stats.perPlayer[pid] = { drinks: 0, blackouts: 0, deaths: 0, duelsWon: 0, duelsLost: 0 };
  s.houseRules = cfg.houseRules;
  s.reactionPrefs = {};
  s.result = null;
  emit(s, { t: 'CONSTELLATION', to: first });
  push(s, turn('BEGIN', s.startingPlayerId));
  run(s);
  return s;
}

/**
 * 中途加入（§13.11）：在回合結束時由伺服器送 PLAYER_JOIN。
 * 角色從尚未使用的角色挑（指定時用指定的）；晶石＝活人平均（捨去，至少 5）＋角色調整；道具從牌庫頂抽 2 張。
 */
export function joinPlayer(
  s: S,
  id: PlayerId,
  nickname: string,
  insertAfter: PlayerId | undefined,
  roleId: RoleId | undefined,
): string | null {
  if (s.turnOrder.length >= 6) return '已滿 6 人';
  if (s.isFinalRound || s.phase === 'GAME_OVER') return '已進入最後一輪，不能加入';
  if (s.players[id]) return '玩家已存在';
  const used = new Set(Object.values(s.players).map((p) => p.roleId));
  const free = ROLES.map((r) => r.id).filter((r) => !used.has(r));
  const role = roleId && free.includes(roleId) ? roleId : free[randInt(s, free.length)];
  if (!role) return '沒有可用的角色';
  const living = alive(s);
  const avg =
    living.length > 0
      ? Math.floor(living.reduce((a, x) => a + P(s, x).crystals, 0) / living.length)
      : 5;
  const crystals = Math.max(5, avg) + ROLE_BY_ID[role].crystalAdjust;
  const after =
    insertAfter && s.turnOrder.includes(insertAfter)
      ? insertAfter
      : (s.turnOrder[s.turnOrder.length - 1] ?? '');
  const idx = s.turnOrder.indexOf(after) + 1;
  s.turnOrder.splice(idx, 0, id);
  s.players[id] = { ...newPlayer(id, nickname, false, role, 0, crystals), joinedMidgame: true };
  s.turnOrder.forEach((pid, i) => {
    P(s, pid).seatIndex = i + 1;
  });
  s.playerCount = s.turnOrder.length;
  s.moon.max = moonMaxFor(s.playerCount);
  s.stats.perPlayer[id] = { drinks: 0, blackouts: 0, deaths: 0, duelsWon: 0, duelsLost: 0 };
  s.eliminationCandidateId = null;
  // 抽 2 張道具；抽到聖物時放回原位置下方第 3 張再補抽
  let got = 0;
  for (let guard = 0; got < 2 && guard < 10; guard++) {
    const top = s.decks.item[s.decks.item.length - 1];
    if (!top) break;
    if (isRelicId(top)) {
      s.decks.item.pop();
      s.decks.item.splice(Math.max(0, s.decks.item.length - 3), 0, top);
      continue;
    }
    moveCard(s, top, { zone: 'HAND_ITEM', playerId: id });
    got += 1;
  }
  emit(s, { t: 'TEXT', text: `${nickname}加入了酒館（${ROLE_BY_ID[role].name}）`, tone: 'GOOD' });
  return null;
}
