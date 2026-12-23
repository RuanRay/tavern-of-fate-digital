/**
 * 投影（規格書 §4.5）：從完整狀態產生大螢幕的公開資料與每位玩家的私有資料。
 * 只用白名單欄位組裝；findLeaks 再檢查序列化結果不含任何隱藏的牌（INV-09）。
 */
import { ITEM_PRICE, MINIGAME_BY_ID, RELIC_BY_ID, itemTemplate, relicPrice } from '@tavern/catalog';
import type {
  DecisionRequest,
  DuelPublicState,
  FinalScoreEntry,
  GameResult,
  GameStatsSummary,
  LogEntry,
  MarketSlot,
  MinigameId,
  PlayerPublic,
  PrivateView,
  PublicGameView,
  StatusPublic,
} from '@tavern/protocol';
import { isRelicId, tplOf } from './cards-zone.ts';
import type { GameEvent, GameState, PlayerId, StatusId } from './state/types.ts';
import { BOARD, P, alive, itemsOf, majorsOf, relicOf, score, tavernsOf } from './util.ts';
import { availableActions } from './engine.ts';

const STATUS_LABEL: Record<StatusId, string> = {
  PAUSED: '下次暫停',
  MONASTERY: '修道院靜修',
  DUEL_SHIELD: '不對決',
  NO_DUEL_INITIATE: '不能發起對決',
  HERMIT: '隱者',
  DIVINE_JUDGEMENT: '神罰',
  RUMOR: '謠言',
  ALLY: '結盟',
  NO_DRINK: '免喝',
  STEADFAST: '堅守',
  GUARD_WEALTH: '守財',
  PRIESTESS_PEEK: '女祭司',
  WRAITH_CHAINED: '怨靈鎖鏈',
};

export interface SeatRuntime {
  connected: boolean;
  bot: boolean;
}

export function minigameInfo(s: GameState, n: number | null): { title: string; rules: string } {
  if (!n) return { title: '', rules: '' };
  const custom = s.houseRules.customMinigames?.[String(n) as '1'];
  if (custom) return { title: custom.title, rules: custom.description };
  const m = MINIGAME_BY_ID[String(n)];
  return { title: m?.name ?? '', rules: m?.rules ?? '' };
}

function playerPublic(s: GameState, id: PlayerId, rt: SeatRuntime | undefined): PlayerPublic {
  const p = P(s, id);
  const relic = relicOf(s, id);
  const rs = relic ? s.relics[relic] : null;
  const owned = tavernsOf(s, id);
  const full = new Set<string>();
  for (const t of BOARD.taverns) {
    if (BOARD.districtTaverns(t.district).every((x) => owned.includes(x))) full.add(t.district);
  }
  const statuses: StatusPublic[] = p.statuses.map((x) => ({
    id: x.statusId,
    label: STATUS_LABEL[x.statusId],
    ...(x.sourcePlayerId ? { sourcePlayerId: x.sourcePlayerId } : {}),
  }));
  const majors = majorsOf(s, id);
  return {
    id,
    nickname: p.nickname,
    seatIndex: p.seatIndex,
    roleId: p.roleId,
    isHost: p.isHost,
    connected: rt?.connected ?? true,
    bot: rt?.bot ?? false,
    tileId: p.tileId,
    isGhost: p.isGhost,
    hp: p.hp,
    maxHp: p.maxHp,
    drunk: p.drunkenness,
    crystals: p.crystals,
    soulFire: p.soulFire,
    itemCount: itemsOf(s, id).length,
    majorCount: majors.length,
    publicMajors: majors
      .map((m) => s.tarot[m])
      .filter((t): t is NonNullable<typeof t> => !!t && t.isPublic)
      .map((t) => ({
        instanceId: t.instanceId,
        templateId: t.templateId,
        orientation: t.orientation,
      })),
    relic:
      relic && rs?.escortMode
        ? {
            relicId: relic,
            escortMode: rs.escortMode,
            passedTempleCheckpoint: rs.passedTempleCheckpoint,
          }
        : null,
    statuses,
    score: score(s, id),
    skillUsedThisLap: p.skillUsedThisLap,
    tavernCount: owned.length,
    fullDistricts: [...full],
    joinedMidgame: p.joinedMidgame,
  };
}

function market(s: GameState): MarketSlot[] {
  return s.decks.blackMarket.map((id) => {
    if (isRelicId(id))
      return { id, kind: 'RELIC' as const, templateId: id, price: relicPrice(id, s.playerCount) };
    const tpl = tplOf(s, id);
    return {
      id,
      kind: 'ITEM' as const,
      templateId: tpl,
      price: ITEM_PRICE[itemTemplate(tpl).rarity],
    };
  });
}

function duelPublic(s: GameState, adjudicatorId: string | null): DuelPublicState | null {
  const d = s.duel;
  if (!d) return null;
  const info = minigameInfo(s, d.minigame);
  const showDice = d.minigame !== 7 || d.liarOpen || d.stage === 'ROLLOFF' || d.stage === 'DONE';
  return {
    duelId: d.duelId,
    attackerId: d.attackerId,
    defenderId: d.defenderId,
    mode: d.mode,
    stage: d.stage === 'PRE_ITEMS' ? 'PICK' : d.stage,
    minigame: (d.minigame ?? null) as MinigameId | null,
    minigameTitle: info.title,
    minigameRules: info.rules,
    dice: d.dice && showDice ? d.dice : d.dice ? { attacker: null, defender: null } : null,
    reported: { attacker: d.reports.attacker !== null, defender: d.reports.defender !== null },
    tieCount: d.tieCount,
    adjudicatorId: d.stage === 'VERDICT' ? adjudicatorId : null,
    winnerId: d.winnerId,
  };
}

/** 房主是當事人時，裁決改由座位順序下一位非當事人的在線玩家（使用者 2026-12-14 確認） */
export function duelAdjudicator(
  s: GameState,
  hostId: PlayerId,
  online: (id: PlayerId) => boolean,
): PlayerId | null {
  const d = s.duel;
  if (!d) return null;
  if (hostId !== d.attackerId && hostId !== d.defenderId) return hostId;
  const i = s.turnOrder.indexOf(hostId);
  for (let k = 1; k < s.turnOrder.length; k++) {
    const id = s.turnOrder[(i + k) % s.turnOrder.length];
    if (id && id !== d.attackerId && id !== d.defenderId && online(id)) return id;
  }
  return null;
}

export function finalScores(s: GameState): FinalScoreEntry[] {
  const rows = s.turnOrder.map((id) => {
    const p = P(s, id);
    const tav = BOARD.taverns
      .filter((t) => s.taverns[String(t.id)]?.ownerId === id)
      .reduce((a, t) => a + t.price, 0);
    const r = relicOf(s, id);
    const relicValue = r ? RELIC_BY_ID[r].scoreValue : 0;
    return {
      playerId: id,
      nickname: p.nickname,
      crystals: p.crystals,
      tavernValue: tav,
      relicValue,
      total: p.crystals + tav + relicValue,
      drunk: p.drunkenness,
      isGhost: p.isGhost,
      rank: 0,
    };
  });
  const sorted = [...rows].sort(
    (a, b) => Number(a.isGhost) - Number(b.isGhost) || b.total - a.total || a.drunk - b.drunk,
  );
  sorted.forEach((r, i) => {
    const prev = sorted[i - 1];
    r.rank =
      prev && prev.isGhost === r.isGhost && prev.total === r.total && prev.drunk === r.drunk
        ? prev.rank
        : i + 1;
  });
  return sorted;
}

export function statsSummary(s: GameState, now: number): GameStatsSummary {
  const per = s.stats.perPlayer;
  const ids = Object.keys(per);
  const top = (k: 'drinks' | 'blackouts') => {
    const v = Math.max(0, ...ids.map((id) => per[id]?.[k] ?? 0));
    return { playerIds: v > 0 ? ids.filter((id) => per[id]?.[k] === v) : [], value: v };
  };
  const ms = Math.max(0, now - s.stats.startedAt - s.stats.pausedMs);
  const min = Math.floor(ms / 60000);
  const rounds = Math.floor(s.stats.actionCount / Math.max(1, s.turnOrder.length));
  return {
    durationText: min >= 60 ? `${Math.floor(min / 60)} 小時 ${min % 60} 分` : `${min} 分`,
    turnText: `${rounds} 輪（${s.stats.actionCount} 次行動）`,
    duelCount: s.stats.duelCount,
    totalDrinks: ids.reduce((a, id) => a + (per[id]?.drinks ?? 0), 0),
    topDrinkers: top('drinks'),
    topBlackouts: top('blackouts'),
    perPlayer: per,
    partial: s.stats.partial,
  };
}

export interface ProjectionContext {
  seats: Record<PlayerId, SeatRuntime>;
  hostId: PlayerId;
  now: number;
}

export function toPublicGameView(s: GameState, ctx: ProjectionContext): PublicGameView {
  const pend = s.pending;
  let waiting: PublicGameView['waiting'] = { kind: 'NONE' };
  let proxy: PublicGameView['proxy'] = null;
  if (pend?.kind === 'FREE_ACTION')
    waiting = { kind: 'FREE_ACTION', playerId: pend.playerId, window: pend.window };
  else if (pend?.kind === 'DUEL') waiting = { kind: 'DUEL' };
  else if (pend?.kind === 'DECISION') {
    const r = pend.request;
    waiting = r.secret
      ? { kind: 'FATE_FLOWING' }
      : { kind: 'DECISION', playerId: r.responderPlayerId, prompt: r.prompt };
    if (!r.secret && r.responderPlayerId !== r.subjectPlayerId)
      proxy = { responderId: r.responderPlayerId, subjectId: r.subjectPlayerId };
  }
  const online = (id: PlayerId) => ctx.seats[id]?.connected ?? true;
  const result: GameResult | null = s.result
    ? {
        victoryType: s.result.victoryType,
        winnerIds: s.result.winnerIds,
        scoreboard: finalScores(s),
        stats: statsSummary(s, ctx.now),
      }
    : null;
  const w = s.dice;
  return {
    turnOwnerId: s.turnOwnerId,
    turnStep: s.turnStep,
    actionCount: s.stats.actionCount,
    isFinalRound: s.isFinalRound,
    startingPlayerId: s.startingPlayerId,
    moon: { ...s.moon },
    constellation: {
      active: s.constellations.active,
      revealedCount: s.constellations.revealed.length,
      total: 8,
    },
    players: s.turnOrder.map((id) => playerPublic(s, id, ctx.seats[id])),
    taverns: BOARD.taverns.map((t) => ({
      tileId: t.id,
      ownerId: s.taverns[String(t.id)]?.ownerId ?? null,
      willProtected: s.taverns[String(t.id)]?.willProtected ?? false,
    })),
    traps: s.traps.map((t) => t.tileId),
    blackMarket: market(s),
    droppedRelics: Object.entries(s.zones)
      .filter(([id, z]) => isRelicId(id) && z.zone === 'RELIC_DROPPED')
      .map(([id, z]) => ({
        relicId: id as keyof GameState['relics'],
        tileId: z.zone === 'RELIC_DROPPED' ? z.tileId : 0,
      })),
    deckCounts: {
      minor: s.decks.minor.length,
      major: s.decks.major.length,
      item: s.decks.item.length,
    },
    dice: w
      ? (() => {
          const r = w.rolls[0];
          return r
            ? {
                rollerId: r.rollerId,
                moverId: r.moverId,
                die: r.die,
                stage: w.stage,
                raw: r.raw,
                final: r.final,
                steps: r.steps.map((text) => ({ text })),
              }
            : null;
        })()
      : null,
    duel: duelPublic(s, duelAdjudicator(s, ctx.hostId, online)),
    waiting,
    proxy,
    result,
  };
}

export function toDecisionRequest(s: GameState, pid: PlayerId): DecisionRequest | null {
  const pend = s.pending;
  if (pend?.kind !== 'DECISION' || pend.request.responderPlayerId !== pid) return null;
  const r = pend.request;
  return {
    decisionId: r.decisionId,
    responderPlayerId: r.responderPlayerId,
    subjectPlayerId: r.subjectPlayerId,
    kind: r.kind,
    prompt: r.prompt,
    options: r.options,
    pick: r.pick,
    defaultOptionId: r.defaultOptionId,
    timeoutMs: s.houseRules.decisionTimeoutSec * 1000,
    public: r.public,
    ...(r.excluded ? { excluded: r.excluded } : {}),
    ...(r.peek ? { peek: true } : {}),
  };
}

/** 私有資料（不含 log 與房主區塊，由伺服器補上） */
export function toPrivateGamePart(
  s: GameState,
  pid: PlayerId,
): Pick<PrivateView, 'items' | 'majors' | 'available' | 'decision' | 'liarDie' | 'reactionPrefs'> {
  const d = s.duel;
  const liar =
    d && d.minigame === 7 && d.dice
      ? pid === d.attackerId
        ? d.dice.attacker
        : pid === d.defenderId
          ? d.dice.defender
          : null
      : null;
  return {
    items: itemsOf(s, pid).map((id) => ({ instanceId: id, templateId: tplOf(s, id) })),
    majors: majorsOf(s, pid).map((id) => {
      const t = s.tarot[id];
      const show = !!t && t.isPublic;
      return {
        instanceId: id,
        isPublic: show,
        templateId: show && t ? t.templateId : null,
        orientation: show && t ? t.orientation : null,
      };
    }),
    available: availableActions(s, pid),
    decision: toDecisionRequest(s, pid),
    liarDie: liar,
    reactionPrefs: s.reactionPrefs[pid] ?? {},
  };
}

/** 事件 → 紀錄。viewer 為 null 時是公開紀錄；私人事件（onlyFor）只給本人 */
export function eventsToLog(
  s: GameState,
  events: GameEvent[],
  viewer: PlayerId | null,
): LogEntry[] {
  const out: LogEntry[] = [];
  for (const e of events) {
    if (e.onlyFor && e.onlyFor !== viewer) continue;
    if (e.t === 'TEXT')
      out.push({ seq: e.seq, text: e.text, tone: e.tone, ...(e.card ? { card: e.card } : {}) });
    else if (e.t === 'ITEM_GAIN' && viewer === e.playerId) {
      out.push({
        seq: e.seq,
        text: `你取得「${itemTemplate(e.templateId).name}」`,
        tone: 'GOOD',
        card: { kind: 'ITEM', templateId: e.templateId },
      });
    } else if (e.t === 'PEEK' && viewer === e.playerId) {
      out.push({
        seq: e.seq,
        text: `${e.title}：${e.cards.map((c) => c.templateId).join('、')}`,
        tone: 'INFO',
      });
    } else if (e.t === 'SEE_HAND' && viewer === e.playerId) {
      const names = e.templateIds.map((t) => itemTemplate(t).name);
      out.push({
        seq: e.seq,
        text: `${P(s, e.targetId).nickname}的道具：${names.join('、') || '沒有'}`,
        tone: 'INFO',
      });
    }
  }
  return out;
}

/** 演出用的公開事件：去掉私人事件，道具取得只留張數 */
export function publicEvents(events: GameEvent[]): GameEvent[] {
  return events
    .filter((e) => !e.onlyFor && e.t !== 'PEEK' && e.t !== 'SEE_HAND')
    .map((e) => (e.t === 'ITEM_GAIN' ? { ...e, templateId: '' } : e));
}

/**
 * 外洩檢查（INV-09）：序列化後的資料不得含有看不到的牌的實例 ID、隱藏牌面、亂數種子。
 * viewer 為 null 時檢查公開資料。
 */
export function findLeaks(s: GameState, payload: unknown, viewer: PlayerId | null): string[] {
  const json = JSON.stringify(payload);
  const leaks: string[] = [];
  for (const k of ['"rng"', '"effectStack"', '"zones"', '"seed"'])
    if (json.includes(k)) leaks.push(`含有內部欄位 ${k}`);
  const hidden: string[] = [];
  // 引擎刻意給本人看的牌（查看手牌、隱者看牌庫頂等決策選項）
  const shown = new Set<string>();
  if (viewer && s.pending?.kind === 'DECISION' && s.pending.request.responderPlayerId === viewer) {
    for (const o of s.pending.request.options) shown.add(o.id);
  }
  for (const [id, z] of Object.entries(s.zones)) {
    if (isRelicId(id) || shown.has(id)) continue;
    const visible =
      z.zone === 'BLACK_MARKET' ||
      (z.zone === 'HAND_ITEM' && z.playerId === viewer) ||
      (z.zone === 'HAND_MAJOR' && (z.playerId === viewer || s.tarot[id]?.isPublic === true)) ||
      z.zone === 'RESOLVING';
    if (!visible) hidden.push(id);
  }
  for (const id of hidden) if (new RegExp(`"${id}"`).test(json)) leaks.push(`含有看不到的牌 ${id}`);
  // 盲蓋大牌的牌面：只有公開過的才能出現 templateId
  for (const [id, z] of Object.entries(s.zones)) {
    if (z.zone !== 'HAND_MAJOR') continue;
    const t = s.tarot[id];
    if (!t || t.isPublic) continue;
    const re = new RegExp(`"instanceId":"${id}"[^}]*"templateId":"MAJOR_`);
    if (re.test(json)) leaks.push(`盲蓋大牌 ${id} 的牌面外洩`);
  }
  // 騙子骰開杯前：對手的點數
  const d = s.duel;
  if (d && d.minigame === 7 && !d.liarOpen && d.dice && viewer !== null) {
    const other =
      viewer === d.attackerId ? d.dice.defender : viewer === d.defenderId ? d.dice.attacker : null;
    if (
      other !== null &&
      // 要比對完整數字：自己的 12 不能算成對手的 1
      new RegExp(`"liarDie":${other}(?!\\d)`).test(json) &&
      other !== (viewer === d.attackerId ? d.dice.attacker : d.dice.defender)
    ) {
      leaks.push('騙子骰對手點數外洩');
    }
  }
  if (
    viewer === null &&
    d &&
    d.minigame === 7 &&
    !d.liarOpen &&
    /"dice":\{"attacker":\d/.test(json)
  )
    leaks.push('騙子骰點數出現在公開資料');
  return leaks;
}

export { alive };
