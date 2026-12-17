/** 格子效果：經過、停留、作祟、捕獸夾、撿聖物（設計文件「棋盤」「格子效果」，規格書 §6.2 LAND_RESOLVE） */
import { RELIC_BY_ID } from '@tavern/catalog';
import type { RelicId, RoleId } from '@tavern/protocol';
import { ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import { isRelicId, moveCard } from '../cards-zone.ts';
import { roleDef, roleOf } from '../defs/role-def.ts';
import { tileDef } from '../defs/tile-def.ts';
import {
  damage,
  drink,
  mk,
  type DuelBeginFrame,
  type LandFrame,
  type PassPlayersFrame,
  type PassTileFrame,
} from '../frames.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import { BOARD, P, addStatus, isAlive, nick, relicOf, tavernsOf } from '../util.ts';
import { checkEscort, onStart, tileEnter, tileExit } from './move.ts';
import { gainSoulFire } from './stats.ts';

defineOp<PassTileFrame>('PASS_TILE', (s, f) => {
  const p = P(s, f.mover);
  if (p.isGhost) return;
  const type = BOARD.tile(f.tile).type;
  push(
    s,
    ...(tileDef(type).onPass?.(s, f.mover, f.tile) ?? []),
    ...(roleOf(s, f.mover).onPassTile?.(s, f.mover, type) ?? []),
  );
});

interface ChoosePassedFrame extends Frame {
  op: 'PASS_PLAYERS_CHOICE';
  mover: PlayerId;
  players: PlayerId[];
  /** 角色天賦（角色 ID）或獅子正面 */
  kind: RoleId | 'LEO';
}
defineOp<PassPlayersFrame>('PASS_PLAYERS', (s, f) => {
  const p = P(s, f.mover);
  if (p.isGhost) return;
  const living = f.players.filter((x) => isAlive(s, x));
  const frames: Frame[] = [];
  if (roleOf(s, f.mover).passPlayers?.available(s, f.mover) && living.length > 0) {
    frames.push(
      mk<ChoosePassedFrame>('PASS_PLAYERS_CHOICE', {
        mover: f.mover,
        players: living,
        kind: p.roleId,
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
  const talent = f.kind === 'LEO' ? undefined : roleDef(f.kind).passPlayers;
  const candidates = talent
    ? f.players
    : f.players.filter((x) => canBeDuelTarget(s, x, f.mover, false));
  if (candidates.length === 0) return;
  const ans = ask(s, f, {
    responder: f.mover,
    kind: 'CHOOSE_TARGET_PLAYER',
    prompt: talent?.prompt ?? '金輝加冕：要向經過的哪位玩家發起榮耀之鬥？',
    options: [opt('NONE', '不發動'), ...candidates.map((x) => opt(x, nick(s, x), { playerId: x }))],
    defaultOptionId: 'NONE',
  });
  if (!ans || ans[0] === 'NONE' || !ans[0]) return;
  const target = ans[0];
  if (talent) {
    talent.run(s, f.mover, target);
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
  if (ghostDuel && roleOf(s, target).ghostImmune) return false;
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
  // 2. 作祟：停在亡魂所在的格子（免疫亡魂的角色不受影響）
  if (!roleOf(s, f.mover).ghostImmune) {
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
  frames.push(...(tileDef(tile.type).onLand?.(s, f.mover, tile.id) ?? []));
  frames.push(...(roleOf(s, f.mover).onLand?.(s, f.mover, tile.type) ?? []));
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
  push(s, ...(roleOf(s, id).onLand?.(s, id, 'START') ?? []));
}

function landGhost(s: S, id: PlayerId, tileId: number): void {
  // 亡魂停在活人所在的格子算作祟
  const frames: Frame[] = [];
  for (const o of s.turnOrder) {
    if (o !== id && isAlive(s, o) && P(s, o).tileId === tileId && !roleOf(s, o).ghostImmune) {
      frames.push(drink(o, 1, `${nick(s, id)}作祟`));
      gainSoulFire(s, id, 1);
    }
  }
  frames.push(...(tileDef(BOARD.tile(tileId).type).onGhostLand?.(s, id, tileId) ?? []));
  push(s, ...frames);
}

export { checkEscort, tavernsOf };
