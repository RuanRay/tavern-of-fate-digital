/**
 * 對決（設計文件「對決」、通用規則 7、9、20；規格書 §6.5）。
 * 小遊戲在現實中進行，雙方用手機回報勝負；骰子對決與騙子骰由伺服器擲骰。
 * 回報不一致時由裁決者（房主，或當事人時改由下一位非當事人）決定，伺服器送 DUEL_VERDICT。
 */
import { MINIGAME_BY_ID, itemTemplate } from '@tavern/catalog';
import { again, ask, defineOp, emit, EngineError, opt, push, type S } from '../kernel.ts';
import { discardItem, findItem, prefOf, tplOf } from '../cards-zone.ts';
import { damage, drink, mk, type DuelBeginFrame, type FindOpponentFrame } from '../frames.ts';
import { randInt, rollDie } from '../rng.ts';
import type { DuelState, Frame, PlayerId } from '../state/types.ts';
import {
  BOARD,
  P,
  alive,
  hasStatus,
  isAlive,
  itemsOf,
  nearest,
  nick,
  relicOf,
  relicHolders,
} from '../util.ts';
import { gainCrystals, gainSoulFire, transferCrystals } from './stats.ts';
import { canBeDuelTarget } from './tiles.ts';
import type { DiceResult } from './dice.ts';

const SMOKE = 'ITEM_21_SMOKE_BOMB';
const RUNE = 'ITEM_31_GUARDIAN_RUNE';
const KNIFE = 'ITEM_23_THROWING_KNIFE';
const WHET = 'ITEM_24_WHETSTONE';
const SHIELD = 'ITEM_18_WOODEN_SHIELD';

const D = (s: S): DuelState => {
  if (!s.duel) throw new EngineError('目前沒有對決');
  return s.duel;
};
const ALL_MINIGAMES = [1, 2, 3, 4, 5, 6, 7, 8] as const;

function disabledMinigameSet(s: S): Set<number> {
  return new Set((s.houseRules.disabledMinigames ?? []).map(Number));
}

function enabledMinigames(disabled: Set<number>): number[] {
  const list = ALL_MINIGAMES.filter((n) => !disabled.has(n));
  return list.length > 0 ? list : [...ALL_MINIGAMES];
}

function rollEnabledMinigame(s: S, disabled: Set<number>): number {
  const enabled = enabledMinigames(disabled);
  for (let i = 0; i < 50; i++) {
    const n = rollDie(s);
    if (!disabled.has(n) || disabled.size >= ALL_MINIGAMES.length) return n;
    emit(s, { t: 'TEXT', text: `擲出 ${n}（已停用），重擲`, tone: 'INFO' });
  }
  return enabled[randInt(s, enabled.length)] ?? 1;
}

export const minigameTitle = (n: number | null) =>
  n ? (MINIGAME_BY_ID[String(n)]?.name ?? `小遊戲 ${n}`) : '';

export const duelBegin = (args: Omit<DuelBeginFrame, 'op'>) =>
  mk<DuelBeginFrame>('DUEL_BEGIN', args);

/** 能否發起對決（蒙眼止戈：不能發起；亡魂只能發起亡魂對決） */
export function canInitiateDuel(s: S, id: PlayerId): boolean {
  return !hasStatus(s, id, 'NO_DUEL_INITIATE');
}

/** 由你自己選對手的對決（試煉之地、寶劍王牌、寶劍五）：場上有可選的聖物持有者時必須選持有者 */
export function forcedHolderTargets(s: S, attacker: PlayerId, valid: PlayerId[]): PlayerId[] {
  const holders = relicHolders(s).filter((h) => h !== attacker && valid.includes(h));
  return holders;
}

/** 找對手：試煉之地、最近的玩家、亡魂對決 */
defineOp<FindOpponentFrame>('FIND_OPPONENT', (s, f) => {
  const ghostDuel = f.rule === 'GHOST';
  if (!ghostDuel && (!isAlive(s, f.attacker) || !canInitiateDuel(s, f.attacker))) {
    if (!canInitiateDuel(s, f.attacker))
      emit(s, { t: 'TEXT', text: `${nick(s, f.attacker)}不能發起對決`, tone: 'INFO' });
    return;
  }
  const valid = alive(s).filter((x) => canBeDuelTarget(s, x, f.attacker, ghostDuel));
  if (valid.length === 0) {
    emit(s, { t: 'TEXT', text: `${f.source}：沒有可以對決的對手`, tone: 'INFO' });
    return;
  }
  let pool: PlayerId[] = [];
  if (f.rule === 'TRIAL') {
    pool = forcedHolderTargets(s, f.attacker, valid);
    if (pool.length === 0) {
      const myTile = P(s, f.attacker).tileId;
      const otherTrial = BOARD.of('TRIAL').filter((t) => t !== myTile);
      pool = valid.filter((x) => otherTrial.includes(P(s, x).tileId));
    }
  }
  if (pool.length === 0) pool = nearest(s, f.attacker, valid);
  const ans = ask(s, f, {
    responder: f.attacker,
    kind: 'CHOOSE_TARGET_PLAYER',
    prompt: `${f.source}：選擇對決對手`,
    options: pool.map((x) => opt(x, nick(s, x), { playerId: x })),
  });
  if (!ans) return;
  const target = pool.includes(ans[0] ?? '') ? (ans[0] ?? '') : (pool[0] ?? '');
  if (!target) return;
  push(
    s,
    duelBegin({
      attacker: f.attacker,
      defender: target,
      mode: ghostDuel ? 'GHOST' : 'NORMAL',
      pick: { kind: 'ROLL' },
      source: f.source,
      ...(f.loserExtraHpIfAttackerLoses
        ? { loserExtraHpIfAttackerLoses: f.loserExtraHpIfAttackerLoses }
        : {}),
    }),
  );
});

type BeginFrame = DuelBeginFrame & { stage?: number };

defineOp<BeginFrame>('DUEL_BEGIN', (s, f) => {
  const stage = f.stage ?? 0;
  if (stage === 0) {
    const ghostDuel = f.mode === 'GHOST';
    if (
      !canBeDuelTarget(s, f.defender, f.attacker, ghostDuel) ||
      (!ghostDuel && !isAlive(s, f.attacker))
    ) {
      emit(s, {
        t: 'TEXT',
        text: `${f.source}：${nick(s, f.defender)}不能成為對決對手，對決取消`,
        tone: 'INFO',
      });
      return;
    }
    if (!ghostDuel && !canInitiateDuel(s, f.attacker)) {
      emit(s, { t: 'TEXT', text: `${nick(s, f.attacker)}不能發起對決`, tone: 'INFO' });
      return;
    }
    if (f.mode === 'NORMAL' || f.mode === 'POWER')
      s.turn.duelThisMove = s.turn.duelThisMove || f.attacker === s.turnOwnerId;
    s.seq.duel += 1;
    s.duel = {
      duelId: `u${s.seq.duel}`,
      attackerId: f.attacker,
      defenderId: f.defender,
      mode: f.mode,
      pick: f.pick,
      stage: 'PRE_ITEMS',
      minigame: null,
      rolledOptions: [],
      reports: { attacker: null, defender: null },
      tieCount: 0,
      dice: null,
      liarOpen: false,
      winnerId: null,
      extra: {
        loserExtraHp: f.loserExtraHp ?? 0,
        loserExtraHpIfAttackerLoses: f.loserExtraHpIfAttackerLoses ?? 0,
        winnerStealsCrystals: f.winnerStealsCrystals ?? 0,
        winnerTakesFromLoser: f.winnerTakesFromLoser ?? 0,
        attackerDrinksAlways: f.attackerDrinksAlways ?? 0,
      },
      knives: [],
      whetstones: [],
      preItemsAsked: [],
      sourceText: f.source,
    };
    s.stats.duelCount += 1;
    emit(s, { t: 'DUEL_START', attackerId: f.attacker, defenderId: f.defender, minigame: null });
    emit(s, {
      t: 'TEXT',
      text: `${f.source}：${nick(s, f.attacker)} 對決 ${nick(s, f.defender)}`,
      tone: 'INFO',
    });
    push(s, again(f, { stage: 1 }));
    return;
  }
  const d = D(s);
  // 階段 1：被挑戰者可用煙霧彈或守護符文避戰（獅子負面、亡魂對決不能避戰）
  if (stage === 1) {
    const def = f.defender;
    const opts = [];
    if (d.mode !== 'GHOST' && s.constellations.active !== 'LEO') {
      const holder = relicOf(s, def) !== null;
      const smoke = findItem(s, def, SMOKE);
      const rune = findItem(s, def, RUNE);
      if (smoke && !holder && prefOf(s, def, SMOKE) !== 'NEVER')
        opts.push(
          opt(smoke, '煙霧彈：避開這次對決', {
            card: { kind: 'ITEM' as const, templateId: SMOKE },
          }),
        );
      if (rune && holder && prefOf(s, def, RUNE) !== 'NEVER')
        opts.push(
          opt(rune, '守護符文：避開這次對決', {
            card: { kind: 'ITEM' as const, templateId: RUNE },
          }),
        );
    }
    if (opts.length > 0) {
      const ans = ask(s, f, {
        responder: def,
        kind: 'REACTION_ITEM_WINDOW',
        prompt: `${nick(s, f.attacker)}向你發起對決，要避戰嗎？`,
        options: [opt('NONE', '應戰'), ...opts],
        defaultOptionId: 'NONE',
      });
      if (!ans) return;
      const used = ans[0];
      if (used && used !== 'NONE' && itemsOf(s, def).includes(used)) {
        const tpl = tplOf(s, used);
        discardItem(s, used);
        emit(s, { t: 'ITEM_USED', playerId: def, templateId: tpl });
        emit(s, {
          t: 'TEXT',
          text: `${nick(s, def)}用${itemTemplate(tpl).name}避開了對決`,
          tone: 'INFO',
        });
        emit(s, { t: 'DUEL_END', winnerId: '', loserId: '' });
        s.duel = null;
        return;
      }
    }
    push(s, again(f, { stage: 2 }));
    return;
  }
  // 階段 2：對決前道具（飛刀、磨刀石），發起者先
  if (stage === 2) {
    for (const who of [d.attackerId, d.defenderId]) {
      if (d.preItemsAsked.includes(who) || !isAlive(s, who)) continue;
      const opts = [];
      const knife = findItem(s, who, KNIFE);
      const whet = findItem(s, who, WHET);
      if (knife && d.mode === 'NORMAL')
        opts.push(
          opt(knife, '飛刀：你獲勝時對手多失去 1 生命', {
            card: { kind: 'ITEM' as const, templateId: KNIFE },
          }),
        );
      if (whet && (d.mode === 'NORMAL' || d.mode === 'POWER'))
        opts.push(
          opt(whet, '磨刀石：對手若落敗多失去 3 生命', {
            card: { kind: 'ITEM' as const, templateId: WHET },
          }),
        );
      if (opts.length === 0) {
        d.preItemsAsked.push(who);
        continue;
      }
      const ans = ask(s, f, {
        responder: who,
        kind: 'CHOOSE_CARDS',
        prompt: '對決前：要使用飛刀或磨刀石嗎？（可不選）',
        options: opts,
        pick: { min: 0, max: opts.length },
        defaultOptionId: '',
      });
      if (!ans) return;
      d.preItemsAsked.push(who);
      for (const id of ans) {
        if (!itemsOf(s, who).includes(id)) continue;
        const tpl = tplOf(s, id);
        discardItem(s, id);
        emit(s, { t: 'ITEM_USED', playerId: who, templateId: tpl });
        if (tpl === KNIFE) d.knives.push(who);
        if (tpl === WHET) d.whetstones.push(who);
      }
      push(s, again(f, { stage: 2 }));
      return;
    }
    push(s, again(f, { stage: 3 }));
    return;
  }
  // 階段 3：決定小遊戲
  if (stage === 3) {
    d.stage = 'PICK';
    const disabled = disabledMinigameSet(s);
    let game: number;
    if (d.pick.kind === 'ROLL') {
      game = rollEnabledMinigame(s, disabled);
      emit(s, {
        t: 'TEXT',
        text: `${nick(s, d.attackerId)}擲出 ${game}：${minigameTitle(game)}`,
        tone: 'INFO',
      });
    } else if (d.pick.kind === 'ROLL_TWO') {
      if (d.rolledOptions.length === 0) {
        const enabled = enabledMinigames(disabled);
        for (let i = 0; i < 50; i++) {
          const a = rollDie(s);
          const b = rollDie(s);
          if (!disabled.has(a) || !disabled.has(b) || disabled.size >= ALL_MINIGAMES.length) {
            d.rolledOptions = [a, b];
            break;
          }
          emit(s, { t: 'TEXT', text: `擲出 ${a}、${b}（已停用），重擲`, tone: 'INFO' });
        }
        if (d.rolledOptions.length === 0) {
          d.rolledOptions = [
            enabled[randInt(s, enabled.length)] ?? 1,
            enabled[randInt(s, enabled.length)] ?? 1,
          ];
        }
      }
      const choices = [...new Set(d.rolledOptions.filter((n) => !disabled.has(n)))];
      const hasDisabled = d.rolledOptions.some((n) => disabled.has(n));
      if (hasDisabled && choices.length === 1) {
        game = choices[0] ?? 1;
        emit(s, {
          t: 'TEXT',
          text: `擲出 ${d.rolledOptions.join('、')}，僅 ${game}：${minigameTitle(game)} 可用`,
          tone: 'INFO',
        });
      } else {
        const askChoices = choices.length > 0 ? choices : [...new Set(d.rolledOptions)];
        emit(s, {
          t: 'TEXT',
          text: `擲出 ${d.rolledOptions.join('、')}，從中選 1 種小遊戲`,
          tone: 'INFO',
        });
        const ans = ask(s, f, {
          responder: d.pick.playerId,
          kind: 'CHOOSE_OPTION',
          prompt: '選小遊戲',
          options: askChoices.map((n) =>
            opt(String(n), `${n}. ${minigameTitle(n)}`, {
              detail: MINIGAME_BY_ID[String(n)]?.rules ?? '',
            }),
          ),
        });
        if (!ans) return;
        const picked = Number(ans[0]);
        game = askChoices.includes(picked) ? picked : (askChoices[0] ?? 1);
      }
    } else {
      const choices = enabledMinigames(disabled);
      const ans = ask(s, f, {
        responder: d.pick.playerId,
        kind: 'CHOOSE_OPTION',
        prompt: '選小遊戲',
        options: choices.map((n) =>
          opt(String(n), `${n}. ${minigameTitle(n)}`, {
            detail: MINIGAME_BY_ID[String(n)]?.rules ?? '',
          }),
        ),
      });
      if (!ans) return;
      const picked = Number(ans[0]);
      game = choices.includes(picked) ? picked : (choices[0] ?? 1);
    }
    d.minigame = game;
    emit(s, {
      t: 'DUEL_START',
      attackerId: d.attackerId,
      defenderId: d.defenderId,
      minigame: game,
    });
    push(s, duelPlay({}));
  }
});

/** 開始（或重新）進行小遊戲 */
const duelPlay = defineOp<Frame & { op: 'DUEL_PLAY' }>('DUEL_PLAY', (s) => {
  const d = D(s);
  d.stage = 'PLAY';
  d.reports = { attacker: null, defender: null };
  const rollers = [
    { rollerId: d.attackerId, moverId: d.attackerId },
    { rollerId: d.defenderId, moverId: d.defenderId },
  ];
  if (d.minigame === 5) {
    push(
      s,
      mk('DICE_START', {
        purpose: 'DUEL',
        rollers,
        starter: d.attackerId,
        comparison: true,
        then: { op: 'DUEL_DICE_DONE' },
      }),
    );
    return;
  }
  if (d.minigame === 7) {
    push(
      s,
      mk('DICE_START', {
        purpose: 'DUEL',
        rollers,
        starter: d.attackerId,
        comparison: false,
        ownPreOnly: true,
        then: { op: 'DUEL_LIAR_ROLLED' },
      }),
    );
    return;
  }
  d.stage = 'REPORT';
  s.pending = { kind: 'DUEL', duelId: d.duelId };
});

defineOp<Frame & { op: 'DUEL_DICE_DONE'; results: DiceResult[] }>('DUEL_DICE_DONE', (s, f) => {
  const d = D(s);
  const a = f.results[0]?.final ?? 0;
  const b = f.results[1]?.final ?? 0;
  d.dice = { attacker: a, defender: b };
  if (a === b) {
    tie(s);
    return;
  }
  decide(s, a > b ? d.attackerId : d.defenderId);
});

defineOp<Frame & { op: 'DUEL_LIAR_ROLLED'; results: DiceResult[] }>('DUEL_LIAR_ROLLED', (s, f) => {
  const d = D(s);
  d.dice = { attacker: f.results[0]?.final ?? 0, defender: f.results[1]?.final ?? 0 };
  d.liarOpen = false;
  d.stage = 'REPORT';
  s.pending = { kind: 'DUEL', duelId: d.duelId };
});

/** 平手：第一次再比一次；再平手各擲 D8 比大小直到分出勝負（不能用骰子道具） */
function tie(s: S): void {
  const d = D(s);
  d.tieCount += 1;
  if (d.tieCount === 1) {
    emit(s, { t: 'TEXT', text: '平手，再比一次', tone: 'INFO' });
    push(s, duelPlay({}));
    return;
  }
  d.stage = 'ROLLOFF';
  for (let i = 0; i < 50; i++) {
    const a = rollDie(s);
    const b = rollDie(s);
    emit(s, { t: 'DICE', rollerId: d.attackerId, die: 'D8', raw: a, final: a, steps: [] });
    emit(s, { t: 'DICE', rollerId: d.defenderId, die: 'D8', raw: b, final: b, steps: [] });
    if (a !== b) {
      d.dice = { attacker: a, defender: b };
      decide(s, a > b ? d.attackerId : d.defenderId);
      return;
    }
  }
  decide(s, randInt(s, 2) === 0 ? d.attackerId : d.defenderId);
}

function decide(s: S, winner: PlayerId): void {
  const d = D(s);
  d.winnerId = winner;
  d.stage = 'DONE';
  if (s.pending?.kind === 'DUEL') s.pending = null;
  push(s, mk('DUEL_RESOLVE', { stage: 0 }));
}

/** 伺服器轉來的回報與裁決（engine.ts 呼叫） */
export function duelReport(
  s: S,
  playerId: PlayerId,
  winner: 'ATTACKER' | 'DEFENDER' | 'TIE',
): string | null {
  const d = s.duel;
  if (!d || s.pending?.kind !== 'DUEL' || d.stage !== 'REPORT') return '目前不能回報';
  if (playerId === d.attackerId) d.reports.attacker = winner;
  else if (playerId === d.defenderId) d.reports.defender = winner;
  else return '你不是對決當事人';
  const { attacker, defender } = d.reports;
  if (!attacker || !defender) return null;
  if (attacker !== defender) {
    d.stage = 'VERDICT';
    emit(s, { t: 'TEXT', text: '雙方回報不一致，等待裁決', tone: 'INFO' });
    return null;
  }
  s.pending = null;
  if (attacker === 'TIE') tie(s);
  else decide(s, attacker === 'ATTACKER' ? d.attackerId : d.defenderId);
  return null;
}

export function duelReportTimeout(s: S): string | null {
  const d = s.duel;
  if (d?.stage !== 'REPORT' || !d.reports.attacker === !d.reports.defender)
    return '目前不是只有一方回報';
  d.stage = 'VERDICT';
  emit(s, { t: 'TEXT', text: '只有一方回報，等待裁決', tone: 'INFO' });
  return null;
}

export function duelVerdict(
  s: S,
  verdict: 'ATTACKER' | 'DEFENDER' | 'REMATCH' | 'RANDOM',
): string | null {
  const d = s.duel;
  if (!d || s.pending?.kind !== 'DUEL') return '目前沒有待裁決的對決';
  s.pending = null;
  if (verdict === 'REMATCH') {
    emit(s, { t: 'TEXT', text: '裁決：重新比一次', tone: 'INFO' });
    push(s, duelPlay({}));
    return null;
  }
  const w =
    verdict === 'ATTACKER'
      ? d.attackerId
      : verdict === 'DEFENDER'
        ? d.defenderId
        : randInt(s, 2) === 0
          ? d.attackerId
          : d.defenderId;
  emit(s, { t: 'TEXT', text: `裁決：${nick(s, w)}獲勝`, tone: 'INFO' });
  decide(s, w);
  return null;
}

export function duelOpenCups(s: S, playerId: PlayerId): string | null {
  const d = s.duel;
  if (!d || d.minigame !== 7) return '目前不是騙子骰';
  if (playerId !== d.attackerId && playerId !== d.defenderId) return '你不是對決當事人';
  d.liarOpen = true;
  emit(s, {
    t: 'TEXT',
    text: `開杯！${nick(s, d.attackerId)} ${d.dice?.attacker ?? '?'}、${nick(s, d.defenderId)} ${d.dice?.defender ?? '?'}`,
    tone: 'INFO',
  });
  return null;
}

/** 對決結果（設計文件「對決」結果、榮耀之鬥、亡魂對決、力量正位） */
defineOp<Frame & { op: 'DUEL_RESOLVE'; stage: number }>('DUEL_RESOLVE', (s, f) => {
  const d = D(s);
  const winner = d.winnerId;
  if (!winner) return;
  const loser = winner === d.attackerId ? d.defenderId : d.attackerId;
  const attackerWon = winner === d.attackerId;
  const frames: Frame[] = [];
  if (f.stage === 0) {
    emit(s, { t: 'DUEL_END', winnerId: winner, loserId: loser });
    emit(s, { t: 'TEXT', text: `${nick(s, winner)}贏得對決`, tone: 'INFO' });
    const sw = s.stats.perPlayer[winner];
    const sl = s.stats.perPlayer[loser];
    if (sw) sw.duelsWon += 1;
    if (sl) sl.duelsLost += 1;
  }
  if (d.mode === 'GHOST') {
    if (P(s, winner).isGhost) {
      gainSoulFire(s, winner, 2);
      frames.push(drink(loser, 1, '亡魂對決落敗'));
    }
    finish(s, frames);
    return;
  }
  if (d.mode === 'HONOR') {
    transferCrystals(s, loser, winner, 4);
    frames.push(drink(loser, 1, '榮耀之鬥落敗'));
    finish(s, frames);
    return;
  }
  if (d.mode === 'POWER' && attackerWon) {
    frames.push(damage(loser, 4, winner, '力量', 1));
    finish(s, frames);
    return;
  }
  // 一般結果：輸家失去 3 生命（聖物持有者 4）並喝 1，贏家 +1 晶石
  let hp = relicOf(s, loser) ? 4 : 3;
  if (s.constellations.active === 'LEO') hp += 1;
  if (d.knives.includes(winner)) hp += 1;
  if (d.whetstones.includes(winner)) hp += 3;
  if (attackerWon) hp += d.extra.loserExtraHp;
  else hp += d.extra.loserExtraHpIfAttackerLoses;
  if (hasStatus(s, loser, 'STEADFAST')) hp -= 2;
  // 木盾（反應）：少失去 2 生命
  const shield = findItem(s, loser, SHIELD);
  let useShield = false;
  if (f.stage === 1 && f.answer) useShield = f.answer[0] === 'YES';
  else if (shield && prefOf(s, loser, SHIELD) === 'AUTO_USE') useShield = true;
  else if (shield && prefOf(s, loser, SHIELD) === 'ASK') {
    const ans = ask(s, again(f, { stage: 1 }), {
      responder: loser,
      kind: 'REACTION_ITEM_WINDOW',
      prompt: '對決落敗：要用木盾少失去 2 生命嗎？',
      options: [
        opt('NO', '不使用'),
        opt('YES', '使用木盾', { card: { kind: 'ITEM', templateId: SHIELD } }),
      ],
      defaultOptionId: 'YES',
      secret: true,
    });
    if (!ans) return;
  }
  if (useShield && shield) {
    discardItem(s, shield);
    emit(s, { t: 'ITEM_USED', playerId: loser, templateId: SHIELD });
    hp -= 2;
  }
  frames.push(damage(loser, Math.max(0, hp), winner, '對決落敗'));
  frames.push(drink(loser, 1, '對決落敗'));
  gainCrystals(s, winner, 1);
  if (attackerWon && d.extra.winnerStealsCrystals > 0)
    transferCrystals(s, loser, winner, d.extra.winnerStealsCrystals, true);
  if (d.extra.winnerTakesFromLoser > 0)
    transferCrystals(s, loser, winner, d.extra.winnerTakesFromLoser);
  if (d.extra.attackerDrinksAlways > 0)
    frames.push(drink(d.attackerId, d.extra.attackerDrinksAlways, d.sourceText));
  finish(s, frames);
});

function finish(s: S, frames: Frame[]): void {
  s.duel = null;
  push(s, ...frames);
}
