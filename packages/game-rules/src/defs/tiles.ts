/**
 * 各種格子的效果（設計文件「棋盤」「格子效果」）。
 * 新增格子種類時在 TILES 加一筆；少一筆會編譯失敗（Record<TileType, …>）。
 * 角色天賦不寫在這裡，見 defs/roles/。
 */
import { ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import { drink, mk, type CasinoFrame, type FindOpponentFrame } from '../frames.ts';
import { buyTavern, gainItem, marketBuy } from '../ops/market.ts';
import { onStart } from '../ops/move.ts';
import { gainCrystals, gainSoulFire, loseCrystals, sober } from '../ops/stats.ts';
import { drawTarot } from '../ops/tarot.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import { BOARD, P, addStatus, itemsOf, majorsOf, nextAlive, nick, relicOf } from '../util.ts';
import { roleOf } from './role-def.ts';
import { registerTiles } from './tile-def.ts';

interface PayToPassFrame extends Frame {
  op: 'PAY_TO_PASS';
  who: PlayerId;
  what: 'TEMPLE' | 'GUILD';
}
defineOp<PayToPassFrame>('PAY_TO_PASS', (s, f) => {
  const p = P(s, f.who);
  const keys = f.what === 'GUILD' && relicOf(s, f.who) === 'POPE_TWIN_KEYS';
  let price = 5;
  if (f.what === 'GUILD' && s.constellations.active === 'VIRGO') price -= 2;
  if (keys) price = 0;
  if (f.what === 'TEMPLE' && majorsOf(s, f.who).length >= 2) return;
  if (f.what === 'GUILD' && itemsOf(s, f.who).length >= 4) return;
  if (price > p.crystals) return;
  if (price > 0) {
    const ans = ask(s, f, {
      responder: f.who,
      kind: 'PAY_TO_PASS',
      prompt:
        f.what === 'TEMPLE'
          ? `經過神殿：付 ${price} 晶石抽 1 張大牌？`
          : `經過冒險者工會：付 ${price} 晶石取得道具牌庫頂 1 張？`,
      options: [opt('NO', '不付'), opt('YES', `付 ${price} 晶石`, { costly: true })],
      defaultOptionId: 'NO',
    });
    if (!ans || ans[0] !== 'YES') return;
    loseCrystals(s, f.who, price);
  }
  push(
    s,
    f.what === 'TEMPLE'
      ? drawTarot('MAJOR', f.who)
      : gainItem(f.who, keys ? '教皇雙鑰：經過工會免費' : '經過工會'),
  );
});

interface AlleyFrame extends Frame {
  op: 'ALLEY_CHOICE';
  who: PlayerId;
}
defineOp<AlleyFrame>('ALLEY_CHOICE', (s, f) => {
  const p = P(s, f.who);
  if (p.isGhost) return;
  // 二選一：付不足 3 晶石就只能選暫停（通用規則 1）
  const options = [opt('PAUSE', '下次行動暫停')];
  if (p.crystals >= 3) options.unshift(opt('PAY', '付 3 晶石'));
  const ans = ask(s, f, {
    responder: f.who,
    kind: 'CHOOSE_OPTION',
    prompt: '醉倒巷：付 3 晶石，或下次行動暫停',
    options,
    defaultOptionId: 'PAUSE',
  });
  if (!ans) return;
  if (ans[0] === 'PAY') loseCrystals(s, f.who, 3);
  else {
    addStatus(s, f.who, 'PAUSED', { kind: 'ON_TRIGGER' });
    emit(s, { t: 'TEXT', text: `${p.nickname}醉倒巷子裡，下次行動暫停`, tone: 'BAD' });
  }
});

function tavernLanding(s: S, id: PlayerId, tileId: number): Frame[] {
  const tv = s.taverns[String(tileId)];
  const out: Frame[] = [];
  if (!tv) return out;
  const c = s.constellations.active;
  roleOf(s, id).onLandTavern?.(s, id);
  if (c === 'CANCER') sober(s, id, 1);
  if (tv.ownerId === null) {
    out.push(buyTavern(id, tileId));
  } else if (tv.ownerId === id) {
    gainCrystals(s, id, 1);
  } else {
    const owner = tv.ownerId;
    const tile = BOARD.tile(tileId);
    const both =
      tile.type === 'TAVERN' &&
      BOARD.districtTaverns(tile.district).every((t) => s.taverns[String(t)]?.ownerId === owner);
    let amount = both ? 2 : 1;
    let rent = both ? 3 : 2;
    if (c === 'TAURUS') {
      amount += 2;
      rent += 2;
    }
    out.push(drink(id, amount, `${nick(s, owner)}的酒館`));
    if (tv.willProtected || P(s, owner).isGhost)
      emit(s, { t: 'TEXT', text: '遺囑酒館：照喝，但沒有人領租金', tone: 'INFO' });
    else gainCrystals(s, owner, rent);
    if (c === 'GEMINI') {
      const nx = nextAlive(s, id);
      if (nx) out.push(drink(nx, 1, '雙子負面：下家陪喝', true));
    }
  }
  return out;
}

registerTiles({
  START: {
    onPass: null, // 經過起點的收入在逐格移動時結算（ops/move.ts onStart）
    onLand: (s, me) => {
      onStart(s, me, true, true);
      return [];
    },
    onGhostLand: null,
  },
  TAVERN: { onPass: null, onLand: tavernLanding, onGhostLand: null },
  MONASTERY: {
    onPass: null,
    onLand: (s, me) => {
      sober(s, me, 2);
      addStatus(s, me, 'MONASTERY', { kind: 'SUBJECT_NEXT_TURN_START' });
      emit(s, {
        t: 'TEXT',
        text: `${nick(s, me)}在修道院靜修：醉意 −2，到下次行動前不會成為對決對手`,
        tone: 'GOOD',
      });
      return [];
    },
    onGhostLand: null,
  },
  TRIAL: {
    onPass: null,
    onLand: (s, me) =>
      !s.turn.duelThisMove || s.turnOwnerId !== me
        ? [
            mk<FindOpponentFrame>('FIND_OPPONENT', {
              attacker: me,
              rule: 'TRIAL',
              source: '試煉之地',
            }),
          ]
        : [],
    onGhostLand: (_s, me) => [
      mk<FindOpponentFrame>('FIND_OPPONENT', { attacker: me, rule: 'GHOST', source: '亡魂對決' }),
    ],
  },
  GUILD: {
    onPass: (_s, me) => [mk<PayToPassFrame>('PAY_TO_PASS', { who: me, what: 'GUILD' })],
    onLand: (s, me) => (itemsOf(s, me).length < 4 ? [gainItem(me, '冒險者工會')] : []),
    onGhostLand: null,
  },
  FORTUNE: { onPass: null, onLand: (_s, me) => [drawTarot('MINOR', me)], onGhostLand: null },
  GRAVEYARD: {
    onPass: null,
    onLand: (s, me) => (roleOf(s, me).noGraveyardDrink ? [] : [drink(me, 1, '墓園')]),
    onGhostLand: (s, me) => {
      gainSoulFire(s, me, 2);
      return [];
    },
  },
  TEMPLE: {
    onPass: (_s, me) => [mk<PayToPassFrame>('PAY_TO_PASS', { who: me, what: 'TEMPLE' })],
    onLand: (s, me) => (majorsOf(s, me).length < 2 ? [drawTarot('MAJOR', me)] : []),
    onGhostLand: (s, me) => {
      gainSoulFire(s, me, 1);
      return [];
    },
  },
  BLACK_MARKET: {
    onPass: (_s, me) => [marketBuy(me, 'PASS')],
    onLand: (_s, me) => [marketBuy(me, 'STAY')],
    onGhostLand: null,
  },
  DRUNK_ALLEY: {
    onPass: null,
    onLand: (_s, me) => [drink(me, 1, '醉倒巷'), mk<AlleyFrame>('ALLEY_CHOICE', { who: me })],
    onGhostLand: null,
  },
  CASINO: {
    onPass: null,
    onLand: (_s, me) => [mk<CasinoFrame>('CASINO', { host: me, stage: 0 })],
    onGhostLand: null,
  },
});
