/**
 * 道具定義（擴充架構 E3）。
 * - ACTIVE_ITEMS：在自己的回合主動使用的道具，使用條件與效果都寫在這裡。
 * - PASSIVE_ITEMS：在擲骰、喝酒、對決等流程中觸發的道具，規則留在該流程；這裡只登記在哪裡處理。
 * 每種道具必須恰好登記在其中一張表（test/content-completeness.test.ts 檢查）。
 */
import { CONSTELLATION_BY_ID } from '@tavern/catalog';
import { damage, drink, mk, type UseItemFrame } from '../frames.ts';
import { ask, emit, opt, type S } from '../kernel.ts';
import { gainItem } from '../ops/market.ts';
import { placeMove, stepMove } from '../ops/move.ts';
import { gainCrystals, gainSoulFire, heal, reviveOp, sober } from '../ops/stats.ts';
import { randInt } from '../rng.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import {
  BOARD,
  N,
  P,
  alive,
  clockwiseFrom,
  extremes,
  fwd,
  hasStatus,
  isAlive,
  itemsOf,
  nick,
  otherTargets,
  untargetable,
} from '../util.ts';
import { pickTarget } from './pick-target.ts';
import { roleOf } from './role-def.ts';

/** 現在不能用的原因；可以用時為 null。window A＝擲骰前、B＝移動後 */
type Usable = (s: S, me: PlayerId, window: 'A' | 'B') => string | null;

export interface ActiveItemDef {
  /** 活人主動使用的條件；活人不能主動使用時為 null */
  living: Usable | null;
  /** 亡魂使用的條件；亡魂不能使用時為 null */
  ghost: Usable | null;
  /** 代替擲骰：只能在擲骰前使用，使用後不再擲骰 */
  insteadOfRoll?: true;
  /** 結算效果，回傳接著要結算的效果框；等待回應時回傳 undefined */
  run: (s: S, f: UseItemFrame, me: PlayerId) => Frame[] | undefined;
}

const always: Usable = () => null;
const beforeRoll: Usable = (_s, _me, window) => (window === 'A' ? null : '只能代替擲骰');
const needsOthers: Usable = (s, me) =>
  otherTargets(s, me).length > 0 ? null : '沒有可以指定的玩家';

/** 彈弓：前方 5 格內最近的活人（同格距離 0） */
function slingTargets(s: S, me: PlayerId): PlayerId[] {
  const here = P(s, me).tileId;
  const c = otherTargets(s, me).filter((x) => fwd(here, P(s, x).tileId) <= 5);
  if (c.length === 0) return [];
  const d = Math.min(...c.map((x) => fwd(here, P(s, x).tileId)));
  return c.filter((x) => fwd(here, P(s, x).tileId) === d);
}
/** 盜賊手套：有道具且沒有守財的人 */
const gloveTargets = (s: S, me: PlayerId) =>
  otherTargets(s, me).filter((x) => itemsOf(s, x).length > 0 && !hasStatus(s, x, 'GUARD_WEALTH'));
/** 怨靈鎖鏈：不免疫亡魂的活人 */
const chainTargets = (s: S) =>
  alive(s).filter((x) => !roleOf(s, x).ghostImmune && !untargetable(s, x));

const oneToEight = [1, 2, 3, 4, 5, 6, 7, 8];

/** 水晶球：逐張決定星座牌庫最上面 2 張要不要放到最底 */
function crystalBall(s: S, f: UseItemFrame, me: PlayerId): Frame[] | undefined {
  const saved = f.mem?.['cards'];
  const top = Array.isArray(saved) ? saved : s.constellations.deck.slice(-2).reverse();
  const card = top[f.stage];
  if (!card || !(card in CONSTELLATION_BY_ID)) return [];
  const name = CONSTELLATION_BY_ID[card as keyof typeof CONSTELLATION_BY_ID].name;
  const ans = ask(s, f, {
    responder: me,
    kind: 'CHOOSE_OPTION',
    prompt: `水晶球：第 ${f.stage + 1} 張是「${name}」，要放到最底嗎？`,
    options: [opt('KEEP', '留在原位'), opt('BOTTOM', '放到最底（本局不會出現）')],
    defaultOptionId: 'KEEP',
    peek: true,
    secret: true,
  });
  if (!ans) return undefined;
  if (ans[0] === 'BOTTOM') {
    const deck = s.constellations.deck;
    s.constellations.deck = [...deck.filter((x) => x === card), ...deck.filter((x) => x !== card)];
  }
  if (f.stage > 0 || top.length <= 1) return [];
  return [
    mk<UseItemFrame>('ITEM_EFFECT', {
      by: me,
      templateId: f.templateId,
      stage: 1,
      mem: { cards: top },
    }),
  ];
}

export const ACTIVE_ITEMS: Record<string, ActiveItemDef> = {
  ITEM_16_HEALING_POTION: {
    living: always,
    ghost: null,
    run: (s, _f, me) => {
      heal(s, me, 2);
      return [];
    },
  },
  ITEM_17_CLEAR_WATER: {
    living: always,
    ghost: null,
    run: (s, _f, me) => {
      sober(s, me, 2);
      return [];
    },
  },
  ITEM_19_STRONG_LIQUOR: {
    living: needsOthers,
    ghost: null,
    run: (s, f, me) => {
      const t = pickTarget(s, f, otherTargets(s, me), '烈酒：指定一位玩家喝 2');
      if (t === undefined) return undefined;
      return t ? [drink(t, 2, '烈酒')] : [];
    },
  },
  ITEM_22_BEGGARS_PURSE: {
    living: (s, me) => (P(s, me).crystals <= 5 ? null : '晶石 ≤5 時才能使用'),
    ghost: null,
    run: (s, _f, me) => {
      const poorest = extremes(s, alive(s), (x) => P(s, x).crystals, 'MIN');
      gainCrystals(s, me, poorest.includes(me) ? 5 : 3);
      return [];
    },
  },
  ITEM_25_SLING: {
    living: (s, me) => (slingTargets(s, me).length > 0 ? null : '前方 5 格內沒有活人'),
    ghost: null,
    run: (s, f, me) => {
      const t = pickTarget(s, f, slingTargets(s, me), '彈弓：選擇目標（前方最近的活人）');
      if (t === undefined) return undefined;
      return t ? [damage(t, 2, me, '彈弓')] : [];
    },
  },
  ITEM_26_BEAR_TRAP: {
    living: (s, me) =>
      s.traps.some((t) => t.tileId === P(s, me).tileId) ? '這格已經有捕獸夾' : null,
    ghost: null,
    run: (s, _f, me) => {
      const tileId = P(s, me).tileId;
      s.traps.push({ tileId, ownerId: me });
      emit(s, {
        t: 'TEXT',
        text: `${nick(s, me)}在${BOARD.tile(tileId).name}放了捕獸夾`,
        tone: 'INFO',
      });
      return [];
    },
  },
  ITEM_27_SWAP_CONTRACT: {
    living: needsOthers,
    ghost: null,
    run: (s, f, me) => {
      const t = pickTarget(s, f, otherTargets(s, me), '交換契約：與誰交換位置？');
      if (t === undefined) return undefined;
      return t ? [mk('SWAP_POSITIONS', { a: me, b: t })] : [];
    },
  },
  ITEM_30_CRYSTAL_BALL: { living: always, ghost: null, run: crystalBall },
  ITEM_32_THIEFS_GLOVES: {
    living: (s, me) => (gloveTargets(s, me).length > 0 ? null : '沒有可以偷的道具'),
    ghost: null,
    run: (s, f, me) => {
      const t = pickTarget(s, f, gloveTargets(s, me), '盜賊手套：從誰手中隨機抽走 1 張道具？');
      if (t === undefined) return undefined;
      if (!t) return [];
      const items = itemsOf(s, t);
      const id = items[randInt(s, items.length)];
      return id ? [gainItem(me, `從${nick(s, t)}偷來`, id)] : [];
    },
  },
  ITEM_34_POWDER_KEG: {
    living: always,
    ghost: null,
    run: (s, _f, me) => {
      const here = P(s, me).tileId;
      const tiles = [(here + N - 1) % N, here, (here + 1) % N];
      // 同時死亡從當前行動玩家起順時針逐一結算（規格書 §6.4；P1-42）
      return clockwiseFrom(s, s.turnOwnerId)
        .filter((x) => x !== me && isAlive(s, x) && tiles.includes(P(s, x).tileId))
        .map((x) => damage(x, 2, me, '火藥桶'));
    },
  },
  ITEM_35_TELEPORT_SCROLL: {
    living: beforeRoll,
    ghost: null,
    insteadOfRoll: true,
    run: (s, f, me) => {
      const tiles = oneToEight.map((d) => (P(s, me).tileId + d) % N);
      const ans = ask(s, f, {
        responder: me,
        kind: 'CHOOSE_TARGET_TILE',
        prompt: '傳送卷軸：移動到前方 1～8 格任一格並觸發',
        options: tiles.map((t, i) =>
          opt(String(t), `前方 ${i + 1} 格：${BOARD.tile(t).name}`, { tileId: t }),
        ),
      });
      if (!ans) return undefined;
      return [placeMove({ mover: me, tile: Number(ans[0] ?? tiles[0]), trigger: true })];
    },
  },
  ITEM_36_REVIVAL_CHARM: {
    living: null,
    ghost: always,
    run: (_s, _f, me) => [reviveOp({ target: me, step: 0 })],
  },
  ITEM_37_SOUL_INCENSE: {
    living: always,
    ghost: always,
    run: (s, _f, me) => {
      if (P(s, me).isGhost) gainSoulFire(s, me, 3);
      else heal(s, me, 1);
      return [];
    },
  },
  // 死亡時自動觸發的部分在 ops/stats.ts。
  // 亡魂目前也能「使用」它，但只會棄掉、沒有效果：沿用原行為，是否該禁止待設計者決定
  ITEM_38_LAST_WILL: { living: null, ghost: always, run: () => [] },
  ITEM_39_GRAVE_BELL: {
    living: null,
    ghost: always,
    run: (s, _f, me) => {
      const here = P(s, me).tileId;
      const dist = (t: number) => Math.min(fwd(here, t), N - fwd(here, t));
      // 最近的墓園；同距離取順時針方向
      const tile = BOARD.of('GRAVEYARD').sort(
        (a, b) => dist(a) - dist(b) || fwd(here, a) - fwd(here, b),
      )[0];
      return tile === undefined ? [] : [placeMove({ mover: me, tile, trigger: true })];
    },
  },
  ITEM_40_WRAITH_CHAIN: {
    living: null,
    ghost: (s) => (chainTargets(s).length > 0 ? null : '沒有可以指定的活人'),
    run: (s, f, me) => {
      const t = pickTarget(s, f, chainTargets(s), '怨靈鎖鏈：指定一位活人（下次移動 −3，並喝 1）');
      if (t === undefined) return undefined;
      if (!t) return [];
      P(s, t).statuses.push({
        statusId: 'WRAITH_CHAINED',
        expires: { kind: 'ON_TRIGGER' },
        sourcePlayerId: me,
      });
      return [drink(t, 1, '怨靈鎖鏈')];
    },
  },
  ITEM_41_SHADOW_STEP: {
    living: null,
    ghost: beforeRoll,
    insteadOfRoll: true,
    run: (s, f, me) => {
      const ans = ask(s, f, {
        responder: me,
        kind: 'CHOOSE_OPTION',
        prompt: '暗影步：自選 1～8 步',
        options: oneToEight.map((n) => opt(String(n), `${n} 步`)),
      });
      if (!ans) return undefined;
      const steps = Number(ans[0] ?? 1);
      return [stepMove({ mover: me, steps, dir: 1, reverse: false, trigger: true })];
    },
  },
  // 復活時自動換晶石或生命的部分在 ops/stats.ts；這裡只有活人棄掉換 2 晶石
  ITEM_42_STYX_FARE: {
    living: (s, me) => (P(s, me).crystals <= 3 ? null : '晶石 ≤3 時才能棄掉換 2 晶石'),
    ghost: null,
    run: (s, _f, me) => {
      gainCrystals(s, me, 2);
      return [];
    },
  },
};

/** 流程中觸發的道具 → 處理它的檔案（src/ops/） */
export const PASSIVE_ITEMS: Record<string, 'dice' | 'stats' | 'duel' | 'market' | 'skills'> = {
  ITEM_01_TWIN_DIE: 'dice',
  ITEM_02_LEAD_DIE: 'dice',
  ITEM_03_FATE_REROLL: 'dice',
  ITEM_04_GIANT_DIE: 'dice',
  ITEM_05_CRIT_DIE: 'dice',
  ITEM_06_SOBER_DIE: 'dice',
  ITEM_07_AMULET_DIE: 'dice',
  ITEM_08_DWARF_DIE: 'dice',
  ITEM_09_FLIP_DIE: 'dice',
  ITEM_10_CURSE_DIE: 'dice',
  ITEM_11_PUSH_DIE: 'dice',
  ITEM_12_DECREE_DIE: 'dice',
  ITEM_13_ROYAL_DIE: 'dice',
  ITEM_14_LUCK_THIEF_DIE: 'dice',
  ITEM_15_HANGOVER_HERB: 'stats',
  ITEM_18_WOODEN_SHIELD: 'duel',
  ITEM_20_TAVERN_DEED: 'market',
  ITEM_21_SMOKE_BOMB: 'duel',
  ITEM_23_THROWING_KNIFE: 'duel',
  ITEM_24_WHETSTONE: 'duel',
  ITEM_28_DRUNKARDS_BILL: 'stats',
  ITEM_29_SILENCE_TALISMAN: 'skills',
  ITEM_31_GUARDIAN_RUNE: 'duel',
  ITEM_33_SUBSTITUTE_DOLL: 'stats',
};
