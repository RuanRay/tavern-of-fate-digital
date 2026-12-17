/**
 * 主動使用的道具（自己的回合：一般道具、亡魂道具、代替擲骰）。
 * 反應類與自動道具寫在對應的執行函式：解酒草／醉鬼的帳單（喝）、木盾／煙霧彈／守護符文／飛刀／磨刀石（對決）、
 * 替身人偶（傷害）、遺囑（死亡）、冥河渡資（復活）、酒館地契（買酒館）、護符骰與骰子道具（擲骰）、沉默符咒（技能）。
 */
import { itemTemplate } from '@tavern/catalog';
import { ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import { discardItem, isRelicId, tplOf } from '../cards-zone.ts';
import { roleOf } from '../defs/role-def.ts';
import { damage, drink, mk, type UseItemFrame } from '../frames.ts';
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
  untargetable,
} from '../util.ts';
import { gainItem } from './market.ts';
import { placeMove, stepMove } from './move.ts';
import { gainCrystals, gainSoulFire, heal, reviveOp, sober, virgoDrinkFrame } from './stats.ts';
import { CONSTELLATION_BY_ID } from '@tavern/catalog';

export const ITEM = {
  POTION: 'ITEM_16_HEALING_POTION',
  WATER: 'ITEM_17_CLEAR_WATER',
  LIQUOR: 'ITEM_19_STRONG_LIQUOR',
  PURSE: 'ITEM_22_BEGGARS_PURSE',
  SLING: 'ITEM_25_SLING',
  TRAP: 'ITEM_26_BEAR_TRAP',
  SWAP: 'ITEM_27_SWAP_CONTRACT',
  BALL: 'ITEM_30_CRYSTAL_BALL',
  GLOVES: 'ITEM_32_THIEFS_GLOVES',
  KEG: 'ITEM_34_POWDER_KEG',
  TELEPORT: 'ITEM_35_TELEPORT_SCROLL',
  CHARM: 'ITEM_36_REVIVAL_CHARM',
  INCENSE: 'ITEM_37_SOUL_INCENSE',
  BELL: 'ITEM_39_GRAVE_BELL',
  CHAIN: 'ITEM_40_WRAITH_CHAIN',
  SHADOW: 'ITEM_41_SHADOW_STEP',
  FARE: 'ITEM_42_STYX_FARE',
} as const;

/** 代替擲骰的道具（只能在擲骰前的自由行動時段使用） */
export const INSTEAD_OF_ROLL = new Set<string>([ITEM.TELEPORT, ITEM.SHADOW]);

const otherTargets = (s: S, me: PlayerId) =>
  alive(s).filter((x) => x !== me && !untargetable(s, x));

/** 彈弓：前方 5 格內最近的活人（同格距離 0） */
function slingTarget(s: S, me: PlayerId): PlayerId[] {
  const here = P(s, me).tileId;
  const c = otherTargets(s, me).filter((x) => fwd(here, P(s, x).tileId) <= 5);
  if (c.length === 0) return [];
  const d = Math.min(...c.map((x) => fwd(here, P(s, x).tileId)));
  return c.filter((x) => fwd(here, P(s, x).tileId) === d);
}

/** 這張道具現在能不能主動使用；不能時回傳原因 */
export function itemUsableReason(
  s: S,
  pid: PlayerId,
  templateId: string,
  window: 'A' | 'B',
): string | null {
  const p = P(s, pid);
  const tpl = itemTemplate(templateId);
  if (p.isGhost) {
    if (tpl.category !== 'GHOST' || templateId === ITEM.FARE) return '亡魂只能使用亡魂道具';
    if (
      templateId === ITEM.CHAIN &&
      alive(s).filter((x) => !roleOf(s, x).ghostImmune && !untargetable(s, x)).length === 0
    )
      return '沒有可以指定的活人';
    if (templateId === ITEM.SHADOW && window !== 'A') return '只能代替擲骰';
    return null;
  }
  switch (templateId) {
    case ITEM.TRAP:
      return s.traps.some((t) => t.tileId === p.tileId) ? '這格已經有捕獸夾' : null;
    case ITEM.POTION:
    case ITEM.WATER:
    case ITEM.BALL:
    case ITEM.KEG:
    case ITEM.INCENSE:
      return null;
    case ITEM.LIQUOR:
    case ITEM.SWAP:
      return otherTargets(s, pid).length > 0 ? null : '沒有可以指定的玩家';
    case ITEM.PURSE:
      return p.crystals <= 5 ? null : '晶石 ≤5 時才能使用';
    case ITEM.SLING:
      return slingTarget(s, pid).length > 0 ? null : '前方 5 格內沒有活人';
    case ITEM.GLOVES:
      return otherTargets(s, pid).some(
        (x) => itemsOf(s, x).length > 0 && !hasStatus(s, x, 'GUARD_WEALTH'),
      )
        ? null
        : '沒有可以偷的道具';
    case ITEM.TELEPORT:
      return window === 'A' ? null : '只能代替擲骰';
    case ITEM.FARE:
      return p.crystals <= 3 ? null : '晶石 ≤3 時才能棄掉換 2 晶石';
    default:
      return tpl.timing === 'OWN_TURN' ? null : '這張道具不能主動使用';
  }
}

/** 使用道具：先棄牌、公開使用事件，再結算效果；處女負面在效果之後喝 1 */
export function useItem(s: S, pid: PlayerId, instanceId: string): void {
  const templateId = tplOf(s, instanceId);
  discardItem(s, instanceId);
  emit(s, { t: 'ITEM_USED', playerId: pid, templateId });
  emit(s, {
    t: 'TEXT',
    text: `${nick(s, pid)}使用「${itemTemplate(templateId).name}」`,
    tone: 'INFO',
    card: { kind: 'ITEM', templateId },
  });
  const v = virgoDrinkFrame(s, pid);
  push(s, mk<UseItemFrame>('ITEM_EFFECT', { by: pid, templateId, stage: 0 }), ...(v ? [v] : []));
}

function pickTarget(
  s: S,
  f: UseItemFrame,
  cands: PlayerId[],
  prompt: string,
): PlayerId | null | undefined {
  if (cands.length === 0) return null;
  const ans = ask(s, f, {
    responder: f.by,
    kind: 'CHOOSE_TARGET_PLAYER',
    prompt,
    options: cands.map((x) => opt(x, nick(s, x), { playerId: x })),
  });
  if (!ans) return undefined;
  return cands.includes(ans[0] ?? '') ? (ans[0] ?? null) : (cands[0] ?? null);
}

defineOp<UseItemFrame>('ITEM_EFFECT', (s, f) => {
  const me = f.by;
  const p = P(s, me);
  const frames: Frame[] = [];
  switch (f.templateId) {
    case ITEM.POTION:
      heal(s, me, 2);
      break;
    case ITEM.WATER:
      sober(s, me, 2);
      break;
    case ITEM.LIQUOR: {
      const t = pickTarget(s, f, otherTargets(s, me), '烈酒：指定一位玩家喝 2');
      if (t === undefined) return;
      if (t) frames.push(drink(t, 2, '烈酒'));
      break;
    }
    case ITEM.PURSE: {
      const living = alive(s);
      const poorest = extremes(s, living, (x) => P(s, x).crystals, 'MIN');
      gainCrystals(s, me, poorest.includes(me) ? 5 : 3);
      break;
    }
    case ITEM.SLING: {
      const t = pickTarget(s, f, slingTarget(s, me), '彈弓：選擇目標（前方最近的活人）');
      if (t === undefined) return;
      if (t) frames.push(damage(t, 2, me, '彈弓'));
      break;
    }
    case ITEM.TRAP:
      s.traps.push({ tileId: p.tileId, ownerId: me });
      emit(s, {
        t: 'TEXT',
        text: `${p.nickname}在${BOARD.tile(p.tileId).name}放了捕獸夾`,
        tone: 'INFO',
      });
      break;
    case ITEM.SWAP: {
      const t = pickTarget(s, f, otherTargets(s, me), '交換契約：與誰交換位置？');
      if (t === undefined) return;
      if (t) frames.push(mk('SWAP_POSITIONS', { a: me, b: t }));
      break;
    }
    case ITEM.BALL: {
      const saved = f.mem?.['cards'];
      const top = Array.isArray(saved) ? saved : s.constellations.deck.slice(-2).reverse();
      const stage = f.stage;
      const card = top[stage];
      if (!card || !(card in CONSTELLATION_BY_ID)) break;
      const name = CONSTELLATION_BY_ID[card as keyof typeof CONSTELLATION_BY_ID].name;
      const ans = ask(s, f, {
        responder: me,
        kind: 'CHOOSE_OPTION',
        prompt: `水晶球：第 ${stage + 1} 張是「${name}」，要放到最底嗎？`,
        options: [opt('KEEP', '留在原位'), opt('BOTTOM', '放到最底（本局不會出現）')],
        defaultOptionId: 'KEEP',
        peek: true,
        secret: true,
      });
      if (!ans) return;
      if (ans[0] === 'BOTTOM') {
        const deck = s.constellations.deck;
        s.constellations.deck = [
          ...deck.filter((x) => x === card),
          ...deck.filter((x) => x !== card),
        ];
      }
      if (stage === 0 && top.length > 1) {
        push(
          s,
          mk<UseItemFrame>('ITEM_EFFECT', {
            by: me,
            templateId: f.templateId,
            stage: 1,
            mem: { cards: top },
          }),
        );
        return;
      }
      break;
    }
    case ITEM.GLOVES: {
      const cands = otherTargets(s, me).filter(
        (x) => itemsOf(s, x).length > 0 && !hasStatus(s, x, 'GUARD_WEALTH'),
      );
      const t = pickTarget(s, f, cands, '盜賊手套：從誰手中隨機抽走 1 張道具？');
      if (t === undefined) return;
      if (t) {
        const items = itemsOf(s, t);
        const id = items[randInt(s, items.length)];
        if (id) frames.push(gainItem(me, `從${nick(s, t)}偷來`, id));
      }
      break;
    }
    case ITEM.KEG: {
      const here = p.tileId;
      const tiles = [(here + N - 1) % N, here, (here + 1) % N];
      // 同時死亡從當前行動玩家起順時針逐一結算（規格書 §6.4；P1-42）
      for (const x of clockwiseFrom(s, s.turnOwnerId))
        if (x !== me && isAlive(s, x) && tiles.includes(P(s, x).tileId))
          frames.push(damage(x, 2, me, '火藥桶'));
      break;
    }
    case ITEM.TELEPORT: {
      const here = p.tileId;
      const tiles = [1, 2, 3, 4, 5, 6, 7, 8].map((d) => (here + d) % N);
      const ans = ask(s, f, {
        responder: me,
        kind: 'CHOOSE_TARGET_TILE',
        prompt: '傳送卷軸：移動到前方 1～8 格任一格並觸發',
        options: tiles.map((t, i) =>
          opt(String(t), `前方 ${i + 1} 格：${BOARD.tile(t).name}`, { tileId: t }),
        ),
      });
      if (!ans) return;
      frames.push(placeMove({ mover: me, tile: Number(ans[0] ?? tiles[0]), trigger: true }));
      break;
    }
    case ITEM.CHARM:
      frames.push(reviveOp({ target: me, step: 0 }));
      break;
    case ITEM.INCENSE:
      if (p.isGhost) gainSoulFire(s, me, 3);
      else heal(s, me, 1);
      break;
    case ITEM.BELL: {
      const here = p.tileId;
      const g = BOARD.of('GRAVEYARD').sort(
        (a, b) =>
          Math.min(fwd(here, a), N - fwd(here, a)) - Math.min(fwd(here, b), N - fwd(here, b)) ||
          fwd(here, a) - fwd(here, b),
      )[0];
      if (g !== undefined) frames.push(placeMove({ mover: me, tile: g, trigger: true }));
      break;
    }
    case ITEM.CHAIN: {
      const cands = alive(s).filter((x) => !roleOf(s, x).ghostImmune && !untargetable(s, x));
      const t = pickTarget(s, f, cands, '怨靈鎖鏈：指定一位活人（下次移動 −3，並喝 1）');
      if (t === undefined) return;
      if (t) {
        P(s, t).statuses.push({
          statusId: 'WRAITH_CHAINED',
          expires: { kind: 'ON_TRIGGER' },
          sourcePlayerId: me,
        });
        frames.push(drink(t, 1, '怨靈鎖鏈'));
      }
      break;
    }
    case ITEM.SHADOW: {
      const ans = ask(s, f, {
        responder: me,
        kind: 'CHOOSE_OPTION',
        prompt: '暗影步：自選 1～8 步',
        options: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => opt(String(n), `${n} 步`)),
      });
      if (!ans) return;
      frames.push(
        stepMove({ mover: me, steps: Number(ans[0] ?? 1), dir: 1, reverse: false, trigger: true }),
      );
      break;
    }
    case ITEM.FARE:
      gainCrystals(s, me, 2);
      break;
    default:
      break;
  }
  push(s, ...frames);
});

export { isRelicId };
