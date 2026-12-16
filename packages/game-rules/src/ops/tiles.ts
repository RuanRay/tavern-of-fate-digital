/** 格子效果：經過、停留、作祟、捕獸夾、撿聖物（設計文件「棋盤」「格子效果」，規格書 §6.2 LAND_RESOLVE） */
import { RELIC_BY_ID } from '@tavern/catalog';
import type { RelicId } from '@tavern/protocol';
import { ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import { isRelicId, moveCard } from '../cards-zone.ts';
import {
  damage,
  drink,
  mk,
  type CasinoFrame,
  type DrawTarotFrame,
  type DuelBeginFrame,
  type FindOpponentFrame,
  type LandFrame,
  type PassPlayersFrame,
  type PassTileFrame,
} from '../frames.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import {
  BOARD,
  P,
  addStatus,
  isAlive,
  majorsOf,
  itemsOf,
  nextAlive,
  nick,
  relicOf,
  tavernsOf,
} from '../util.ts';
import { buyTavern, gainItem, marketBuy } from './market.ts';
import { checkEscort, onStart, tileEnter, tileExit } from './move.ts';
import { gainCrystals, gainSoulFire, heal, loseCrystals, sober } from './stats.ts';

const drawTarot = (deck: 'MINOR' | 'MAJOR', drawer: PlayerId, opts: Partial<DrawTarotFrame> = {}) =>
  mk<DrawTarotFrame>('DRAW_TAROT', { deck, drawer, chooser: drawer, stage: 0, ...opts });

/** 祭司天賦：經過或停在墓園、神殿時可以選擇抽 1 張小牌（不能偷看） */
interface PriestDrawFrame extends Frame {
  op: 'PRIEST_DRAW';
  priest: PlayerId;
}
defineOp<PriestDrawFrame>('PRIEST_DRAW', (s, f) => {
  const ans = ask(s, f, {
    responder: f.priest,
    kind: 'CHOOSE_OPTION',
    prompt: '聖域守望：要抽 1 張小牌嗎？（不能偷看）',
    options: [opt('NO', '不抽'), opt('YES', '抽 1 張小牌')],
    defaultOptionId: 'NO',
  });
  if (!ans || ans[0] !== 'YES') return;
  push(s, drawTarot('MINOR', f.priest, { noPeek: true }));
});
const priestDraw = (priest: PlayerId) => mk<PriestDrawFrame>('PRIEST_DRAW', { priest });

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

defineOp<PassTileFrame>('PASS_TILE', (s, f) => {
  const p = P(s, f.mover);
  if (p.isGhost) return;
  const type = BOARD.tile(f.tile).type;
  const frames: Frame[] = [];
  if (type === 'TEMPLE')
    frames.push(mk<PayToPassFrame>('PAY_TO_PASS', { who: f.mover, what: 'TEMPLE' }));
  if (type === 'GUILD')
    frames.push(mk<PayToPassFrame>('PAY_TO_PASS', { who: f.mover, what: 'GUILD' }));
  if (type === 'BLACK_MARKET') frames.push(marketBuy(f.mover, 'PASS'));
  if (p.roleId === 'PRIEST' && (type === 'GRAVEYARD' || type === 'TEMPLE'))
    frames.push(priestDraw(f.mover));
  push(s, ...frames);
});

interface ChoosePassedFrame extends Frame {
  op: 'PASS_PLAYERS_CHOICE';
  mover: PlayerId;
  players: PlayerId[];
  kind: 'BARD' | 'LEO';
}
defineOp<PassPlayersFrame>('PASS_PLAYERS', (s, f) => {
  const p = P(s, f.mover);
  if (p.isGhost) return;
  const living = f.players.filter((x) => isAlive(s, x));
  const frames: Frame[] = [];
  if (p.roleId === 'BARD' && p.bardSongUsesThisLap < 2 && living.length > 0) {
    frames.push(
      mk<ChoosePassedFrame>('PASS_PLAYERS_CHOICE', {
        mover: f.mover,
        players: living,
        kind: 'BARD',
      }),
    );
  }
  if (s.constellations.active === 'LEO' && living.length > 0) {
    frames.push(
      mk<ChoosePassedFrame>('PASS_PLAYERS_CHOICE', {
        mover: f.mover,
        players: living,
        kind: 'LEO',
      }),
    );
  }
  push(s, ...frames);
});
defineOp<ChoosePassedFrame>('PASS_PLAYERS_CHOICE', (s, f) => {
  const bard = f.kind === 'BARD';
  const candidates = bard
    ? f.players
    : f.players.filter((x) => canBeDuelTarget(s, x, f.mover, false));
  if (candidates.length === 0) return;
  const ans = ask(s, f, {
    responder: f.mover,
    kind: 'CHOOSE_TARGET_PLAYER',
    prompt: bard
      ? '勸酒歌：要讓經過的哪位玩家喝 1？（你得 1 晶石賞錢）'
      : '金輝加冕：要向經過的哪位玩家發起榮耀之鬥？',
    options: [opt('NONE', '不發動'), ...candidates.map((x) => opt(x, nick(s, x), { playerId: x }))],
    defaultOptionId: 'NONE',
  });
  if (!ans || ans[0] === 'NONE' || !ans[0]) return;
  const target = ans[0];
  if (bard) {
    P(s, f.mover).bardSongUsesThisLap += 1;
    gainCrystals(s, f.mover, 1);
    push(s, drink(target, 1, '吟遊詩人勸酒歌'));
    return;
  }
  push(
    s,
    mk<DuelBeginFrame>('DUEL_BEGIN', {
      attacker: f.mover,
      defender: target,
      mode: 'HONOR',
      pick: { kind: 'ROLL' },
      source: '獅子正面：榮耀之鬥',
    }),
  );
});

/** 對決保護（通用規則 20）：修道院對聖物持有者無效；蒙眼止戈、鳴金收兵、戀人盟友對所有人有效 */
export function canBeDuelTarget(
  s: S,
  target: PlayerId,
  attacker: PlayerId,
  ghostDuel: boolean,
): boolean {
  const t = P(s, target);
  if (target === attacker) return false;
  if (t.isGhost) return false;
  if (!ghostDuel && P(s, attacker).isGhost) return false;
  const st = t.statuses;
  if (st.some((x) => x.statusId === 'DUEL_SHIELD')) return false;
  if (st.some((x) => x.statusId === 'MONASTERY') && !relicOf(s, target)) return false;
  if (st.some((x) => x.statusId === 'ALLY' && x.sourcePlayerId === attacker)) return false;
  // 祭司不受亡魂影響（亡魂對決無效）
  if (ghostDuel && t.roleId === 'PRIEST') return false;
  return true;
}

defineOp<LandFrame>('LAND', (s, f) => {
  const p = P(s, f.mover);
  const tile = BOARD.tile(f.tile);
  if (p.isGhost) {
    landGhost(s, f.mover, f.tile);
    return;
  }
  // 1. 撿起掉落的聖物：傳送到起點（算停在起點），原格停留效果不結算
  const dropped = Object.entries(s.zones)
    .filter(([, z]) => z.zone === 'RELIC_DROPPED' && z.tileId === f.tile)
    .map(([id]) => id)
    .filter(isRelicId);
  if (dropped.length > 0 && !relicOf(s, f.mover)) {
    const ans = ask(s, f, {
      responder: f.mover,
      kind: 'CHOOSE_OPTION',
      prompt: '這格有掉落的聖物，選一件撿起（撿起後傳送到起點）',
      options: dropped.map((r) =>
        opt(r, RELIC_BY_ID[r].name, { card: { kind: 'RELIC', templateId: r } }),
      ),
    });
    if (!ans) return;
    pickUpRelic(s, f.mover, (ans[0] ?? dropped[0]) as RelicId);
    return;
  }
  const frames: Frame[] = [tileEnter({})];
  // 2. 作祟：停在亡魂所在的格子（祭司不受影響）
  if (p.roleId !== 'PRIEST') {
    for (const g of s.turnOrder) {
      if (g !== f.mover && P(s, g).isGhost && P(s, g).tileId === f.tile) {
        frames.push(drink(f.mover, 1, `${nick(s, g)}作祟`));
        gainSoulFire(s, g, 1);
      }
    }
  }
  // 3. 捕獸夾：下一位停下的其他玩家喝 1 並暫停一次
  const trap = s.traps.find((t) => t.tileId === f.tile && t.ownerId !== f.mover);
  if (trap) {
    s.traps = s.traps.filter((t) => t !== trap);
    addStatus(s, f.mover, 'PAUSED', { kind: 'ON_TRIGGER' });
    frames.push(drink(f.mover, 1, '踩到捕獸夾'));
    emit(s, { t: 'TEXT', text: `${p.nickname}踩到捕獸夾，下次行動暫停`, tone: 'BAD' });
  }
  // 4. 格子停留效果
  frames.push(...landEffects(s, f.mover, tile.id));
  // 5. 星座停留效果
  const c = s.constellations.active;
  if (c === 'SCORPIO' && (tile.type === 'GRAVEYARD' || tile.type === 'TRIAL')) {
    frames.push(damage(f.mover, 1, null, '天蠍負面'));
  }
  frames.push(tileExit({}));
  push(s, ...frames);
});

function pickUpRelic(s: S, id: PlayerId, relic: RelicId): void {
  moveCard(s, relic, { zone: 'RELIC_HELD', playerId: id });
  s.relics[relic].escortMode = 'CHECKPOINT';
  s.relics[relic].passedTempleCheckpoint = false;
  emit(s, { t: 'RELIC', relicId: relic, change: 'PICKED_UP', playerId: id });
  emit(s, {
    t: 'TEXT',
    text: `${nick(s, id)}撿起「${RELIC_BY_ID[relic].name}」，傳送回起點`,
    tone: 'GOOD',
  });
  const p = P(s, id);
  p.tileId = BOARD.start;
  emit(s, { t: 'MOVE', playerId: id, path: [BOARD.start], kind: 'PLACE' });
  onStart(s, id, true, true);
  if (p.roleId === 'TEMPLAR') heal(s, id, 1);
}

function landGhost(s: S, id: PlayerId, tileId: number): void {
  const type = BOARD.tile(tileId).type;
  // 亡魂停在活人所在的格子算作祟
  const frames: Frame[] = [];
  for (const o of s.turnOrder) {
    if (o !== id && isAlive(s, o) && P(s, o).tileId === tileId && P(s, o).roleId !== 'PRIEST') {
      frames.push(drink(o, 1, `${nick(s, id)}作祟`));
      gainSoulFire(s, id, 1);
    }
  }
  if (type === 'GRAVEYARD') gainSoulFire(s, id, 2);
  if (type === 'TEMPLE') gainSoulFire(s, id, 1);
  if (type === 'TRIAL')
    frames.push(
      mk<FindOpponentFrame>('FIND_OPPONENT', { attacker: id, rule: 'GHOST', source: '亡魂對決' }),
    );
  push(s, ...frames);
}

function landEffects(s: S, id: PlayerId, tileId: number): Frame[] {
  const p = P(s, id);
  const tile = BOARD.tile(tileId);
  const out: Frame[] = [];
  const priest = p.roleId === 'PRIEST';
  switch (tile.type) {
    case 'START':
      onStart(s, id, true, true);
      if (p.roleId === 'TEMPLAR') heal(s, id, 1);
      break;
    case 'FORTUNE':
      out.push(drawTarot('MINOR', id));
      break;
    case 'TAVERN':
      out.push(...tavernLanding(s, id, tileId));
      break;
    case 'TRIAL':
      if (!s.turn.duelThisMove || s.turnOwnerId !== id) {
        out.push(
          mk<FindOpponentFrame>('FIND_OPPONENT', {
            attacker: id,
            rule: 'TRIAL',
            source: '試煉之地',
          }),
        );
      }
      break;
    case 'TEMPLE':
      if (p.roleId === 'TEMPLAR') heal(s, id, 1);
      if (majorsOf(s, id).length < 2) out.push(drawTarot('MAJOR', id));
      if (priest) out.push(priestDraw(id));
      break;
    case 'GUILD':
      if (itemsOf(s, id).length < 4) out.push(gainItem(id, '冒險者工會'));
      break;
    case 'BLACK_MARKET':
      out.push(marketBuy(id, 'STAY'));
      break;
    case 'CASINO':
      out.push(mk<CasinoFrame>('CASINO', { host: id, stage: 0 }));
      break;
    case 'DRUNK_ALLEY':
      out.push(drink(id, 1, '醉倒巷'), mk<AlleyFrame>('ALLEY_CHOICE', { who: id }));
      break;
    case 'GRAVEYARD':
      if (!priest) out.push(drink(id, 1, '墓園'));
      if (priest) out.push(priestDraw(id));
      break;
    case 'MONASTERY':
      sober(s, id, 2);
      addStatus(s, id, 'MONASTERY', { kind: 'SUBJECT_NEXT_TURN_START' });
      emit(s, {
        t: 'TEXT',
        text: `${p.nickname}在修道院靜修：醉意 −2，到下次行動前不會成為對決對手`,
        tone: 'GOOD',
      });
      break;
  }
  return out;
}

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
  const p = P(s, id);
  const tv = s.taverns[String(tileId)];
  const out: Frame[] = [];
  if (!tv) return out;
  const c = s.constellations.active;
  if (p.roleId === 'MERCHANT') gainCrystals(s, id, 1);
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

export { checkEscort, tavernsOf };
