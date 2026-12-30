/** 引擎以外的公開狀態（規格書 §4.5）：第幾輪、下一位、賭場跟注、對決獎懲。由伺服器填進投影 */
import { ROLE_BY_ID } from '@tavern/catalog';
import { applyAction, createGame, type GameState } from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  type CasinoPublic,
  type CasinoStatus,
  type DecisionRequest,
  type MarketSlot,
  type PublicView,
} from '@tavern/protocol';

/** actionCount 在回合開始時就加一：4 人局的第 1～4 次行動都是第 1 輪 */
export const roundOf = (s: GameState): number =>
  Math.max(1, Math.ceil(s.stats.actionCount / Math.max(1, s.turnOrder.length)));

/** 下一個行動的人：跳過要暫停的；最後一輪輪完（起始玩家的上家）就沒有下一位 */
export function nextPlayerOf(s: GameState): string | null {
  if (s.phase === 'GAME_OVER') return null;
  const n = s.turnOrder.length;
  const now = s.turnOrder.indexOf(s.turnOwnerId);
  for (let i = 1; i < n; i++) {
    const id = s.turnOrder[(now + i) % n];
    if (!id || (s.isFinalRound && id === s.startingPlayerId)) return null;
    if (!s.players[id]?.statuses.some((x) => x.statusId === 'PAUSED')) return id;
  }
  return null;
}

/** 正在逐一詢問跟注時才有；跟不跟是公開決策，每個人的回答全桌都看得到 */
export function casinoOf(s: GameState): CasinoPublic | null {
  if (s.pending?.kind !== 'DECISION') return null;
  const f = s.pending.frame;
  if (f.op !== 'CASINO' || f['stage'] !== 1) return null;
  const hostId = String(f['host']);
  const bet = Number(f['bet']);
  const joiners = f['joiners'] as string[];
  const start = s.turnOrder.indexOf(hostId);
  const others = [...s.turnOrder.slice(start + 1), ...s.turnOrder.slice(0, start)];
  // idx 是活人之中的第幾位（與引擎的詢問順序相同）
  const alive = others.filter((id) => !s.players[id]?.isGhost);
  const ghosts = others.filter((id) => s.players[id]?.isGhost);
  const status = (id: string, i: number): CasinoStatus => {
    if (i === f['idx']) return 'ASKING';
    if (joiners.includes(id)) return 'JOINED';
    if ((s.players[id]?.crystals ?? 0) < bet) return 'CANNOT';
    return i < Number(f['idx']) ? 'DECLINED' : 'WAITING';
  };
  return {
    hostId,
    bet,
    others: [
      ...alive.map((playerId, i) => ({ playerId, status: status(playerId, i) })),
      ...ghosts.map((playerId) => ({ playerId, status: 'GHOST' as const })),
    ],
  };
}

type Duel = NonNullable<GameState['duel']>;

/** 一般結果下，輸家失去的生命（與引擎 DUEL_RESOLVE 相同，由測試對照）；不含手上的木盾，那是私有資料 */
export function duelLoss(s: GameState, d: Duel, winner: string): number {
  const loser = winner === d.attackerId ? d.defenderId : d.attackerId;
  const relic = Object.values(s.zones).some((z) => z.zone === 'RELIC_HELD' && z.playerId === loser);
  const steady = s.players[loser]?.statuses.some((x) => x.statusId === 'STEADFAST');
  return Math.max(
    0,
    (relic ? 4 : 3) +
      (s.constellations.active === 'LEO' ? 1 : 0) +
      (d.knives.includes(winner) ? 1 : 0) +
      (d.whetstones.includes(winner) ? 3 : 0) +
      (winner === d.attackerId ? d.extra.loserExtraHp : d.extra.loserExtraHpIfAttackerLoses) -
      (steady ? 2 : 0),
  );
}

/** 對決的輸贏結果說明 */
export function duelStakes(s: GameState): string | null {
  const d = s.duel;
  if (!d) return null;
  const nick = (id: string) => s.players[id]?.nickname ?? id;
  const [a, b] = [nick(d.attackerId), nick(d.defenderId)];
  if (d.mode === 'HONOR') return '輸家給贏家 4 晶石並喝 1';
  if (d.mode === 'GHOST') {
    const [ghost, living] = s.players[d.attackerId]?.isGhost ? [a, b] : [b, a];
    return `${ghost}贏：得 2 魂火，${living}喝 1；${living}贏：雙方都沒有損失`;
  }
  const ifA = duelLoss(s, d, d.attackerId);
  const ifB = duelLoss(s, d, d.defenderId);
  if (d.mode === 'POWER')
    return `${a}贏：${b}失去 4 生命（至少留 1）；${b}贏：${a}失去 ${ifB} 生命並喝 1，${b} +1 晶石`;
  const more = [
    d.extra.winnerStealsCrystals > 0 ? `${a}贏時再奪走 ${d.extra.winnerStealsCrystals} 晶石` : '',
    d.extra.winnerTakesFromLoser > 0 ? `贏家再拿輸家 ${d.extra.winnerTakesFromLoser} 晶石` : '',
    d.extra.attackerDrinksAlways > 0 ? `${a}無論輸贏再喝 ${d.extra.attackerDrinksAlways}` : '',
  ];
  const other = ifA === ifB ? '' : `（${a}輸則失去 ${ifB}）`;
  return [`輸家失去 ${ifA} 生命${other}並喝 1`, '贏家 +1 晶石', ...more].filter(Boolean).join('；');
}

const HAND_LIMIT = 4;

/** 黑市的每個選項補上售價、買後剩餘，買不了的列出原因。售價以引擎試買一次取得，不另外寫一份價格規則 */
export function withPrices(
  s: GameState,
  req: DecisionRequest,
  market: MarketSlot[],
  hand: number,
): DecisionRequest {
  if (req.kind !== 'BLACK_MARKET_BUY' || s.pending?.kind !== 'DECISION') return req;
  const pid = req.responderPlayerId;
  const now = s.players[pid]?.crystals ?? 0;
  // 免費拿的模式沒有付款，也不列出拿不了的
  const free = String(s.pending.frame['mode']).startsWith('FREE');
  const buyOf = (slot: MarketSlot) => {
    const events = free
      ? []
      : applyAction(s, {
          type: 'DECIDE',
          playerId: pid,
          decisionId: req.decisionId,
          optionIds: [slot.id],
        }).events;
    // 第一筆晶石變動就是付款，之後的可能是接著走到別格的效果
    const paid = events.find((e) => e.t === 'STAT' && e.playerId === pid && e.stat === 'CRYSTALS');
    const crystalsLeft = paid?.t === 'STAT' ? paid.to : now;
    const price = now - crystalsLeft;
    return {
      price,
      ...(price < slot.price ? { basePrice: slot.price } : {}),
      crystalsLeft,
      discard: slot.kind === 'ITEM' ? Math.max(0, hand + 1 - HAND_LIMIT) : 0,
    };
  };
  const options = req.options.map((o) => {
    const slot = market.find((m) => m.id === o.id);
    return slot ? { ...o, buy: buyOf(slot) } : o;
  });
  const hasRelic = Object.values(s.zones).some(
    (z) => z.zone === 'RELIC_HELD' && z.playerId === pid,
  );
  const excluded = free
    ? []
    : market
        .filter((m) => !req.options.some((o) => o.id === m.id))
        .map((m) => ({
          id: m.id,
          reason: m.kind === 'RELIC' && hasRelic ? '已持有聖物' : '晶石不足',
        }));
  return { ...req, options, ...(excluded.length > 0 ? { excluded } : {}) };
}

const setups = new Map<number, NonNullable<NonNullable<PublicView['lobby']>['setup']>>();

/** 這個人數開局的月相上限與起始晶石（扣掉角色加減）：直接開一局來看，不另外寫一份數字 */
export function setupOf(playerCount: number) {
  const n = Math.min(6, Math.max(3, playerCount));
  const known = setups.get(n);
  if (known) return known;
  const s = createGame({
    gameId: 'setup',
    seed: [1, 2, 3, 4],
    startedAt: 0,
    houseRules: DEFAULT_HOUSE_RULES,
    players: Array.from({ length: n }, (_, i) => ({
      id: `p${i}`,
      nickname: `p${i}`,
      isHost: i === 0,
    })),
  });
  const crystals = s.turnOrder.map((id) => {
    const p = s.players[id];
    return p ? p.crystals - ROLE_BY_ID[p.roleId].crystalAdjust : 0;
  });
  const setup = {
    moonMax: s.moon.max,
    crystals: crystals[0] ?? 0,
    lastSeatCrystals: crystals.at(-1) ?? 0,
  };
  setups.set(n, setup);
  return setup;
}
