/**
 * 把伺服器給的公開投影整理成畫面要顯示的文字與標記（不計算任何規則，§11.3 的顯示門檻除外）。
 * 純函式，不依賴 Phaser。
 */
import {
  BOARD_INDEX,
  CONSTELLATION_BY_ID,
  ITEM_BY_ID,
  MAJOR_BY_ID,
  RELIC_BY_ID,
  ROLE_BY_ID,
} from '@tavern/catalog';
import type { MarketSlot, PlayerPublic, PublicGameView, PublicView } from '@tavern/protocol';
import {
  ART_BACK,
  artPath,
  avatarArt,
  BOARD_ART,
  CONSTELLATION_BACK,
  screenLayout,
  screenStrings as S,
  tileArt,
} from '@tavern/ui-tokens';

/** 顯示門檻（§11.3）：活人生命 ≤ 2 紅色；亡魂魂火 ≥ 7 即將復活；醉意 5 脈衝 */
export const HP_LOW = 2;
export const SOUL_REVIVE = 7;
export const DRUNK_MAX = 5;

export interface CardModel {
  id: string;
  seatNo: number;
  nickname: string;
  roleId: PlayerPublic['roleId'];
  roleName: string;
  /** 頭像圖的路徑；還沒分配角色時為 null */
  avatar: string | null;
  active: boolean;
  offline: boolean;
  bot: boolean;
  ghost: boolean;
  tags: string[];
  hp: number;
  drunk: number;
  crystals: number;
  soulFire: number;
  hpLow: boolean;
  drunkMax: boolean;
  reviveSoon: boolean;
  taverns: number;
  items: number;
  majors: number;
  hasRelic: boolean;
  /** 同區全佔的街區（伺服器給） */
  fullDistricts: string[];
  /** 已公開的大牌；initial 是名稱第一個字，沒有圖時代替縮圖 */
  publicMajors: { templateId: string; initial: string }[];
  /** 正在公開詢問他的短句（「跟注？」），排在標籤第一格 */
  asking: string | null;
  /** 斷片時代理這張卡的座號 */
  proxySeat: number | null;
}

/** 狀態標籤：行動中占第一格，最多顯示 3 個，溢出以 +N 表示 */
export function tagsFor(
  p: PlayerPublic,
  active: boolean,
  max: number = screenLayout.maxTags,
  proxySeat: number | null = null,
): string[] {
  const all = [
    ...(active ? [S.active] : []),
    ...(p.isGhost ? [S.ghost] : []),
    ...(!p.isGhost && p.hp <= HP_LOW ? [S.dying] : []),
    ...(p.isGhost && p.soulFire >= SOUL_REVIVE ? [S.reviveSoon] : []),
    ...(p.bot ? [S.bot] : []),
    ...p.statuses.map((s) => s.label),
    ...(proxySeat === null ? [] : [S.proxyBy(proxySeat)]),
  ];
  return all.length <= max ? all : [...all.slice(0, max), S.moreTags(all.length - max)];
}

/** 結盟要寫對象的座號 */
const withAlly = (p: PlayerPublic, g: PublicGameView): PlayerPublic['statuses'] =>
  p.statuses.map((s) => {
    const ally = s.id === 'ALLY' && g.players.find((x) => x.id === s.sourcePlayerId);
    return ally ? { ...s, label: `${s.label} ${S.seatNo(ally.seatIndex + 1)}` } : s;
  });

export function cardModel(p: PlayerPublic, g: PublicGameView): CardModel {
  const active = p.id === g.turnOwnerId && g.result === null;
  const responder =
    g.proxy?.subjectId === p.id ? g.players.find((x) => x.id === g.proxy?.responderId) : undefined;
  const proxySeat = responder ? responder.seatIndex + 1 : null;
  const w = g.waiting;
  // 只放公開、有倒數的短問句；長句放不進標籤
  const asking =
    w.kind === 'DECISION' && w.playerId === p.id && w.deadline && !w.peek && w.prompt.length <= 6
      ? w.prompt
      : null;
  const tags = tagsFor(
    { ...p, statuses: withAlly(p, g) },
    active,
    screenLayout.maxTags - (asking ? 1 : 0),
    proxySeat,
  );
  return {
    id: p.id,
    seatNo: p.seatIndex + 1,
    nickname: p.nickname,
    roleId: p.roleId,
    roleName: p.roleId ? ROLE_BY_ID[p.roleId].name : '',
    avatar: p.roleId ? avatarArt(p.roleId) : null,
    active,
    offline: !p.connected,
    bot: p.bot,
    ghost: p.isGhost,
    tags: asking ? [asking, ...tags] : tags,
    asking,
    proxySeat,
    fullDistricts: p.fullDistricts,
    publicMajors: p.publicMajors.map(({ templateId }) => ({
      templateId,
      initial: [...(MAJOR_BY_ID[templateId]?.name ?? '')][0] ?? '',
    })),
    hp: p.hp,
    drunk: p.drunk,
    crystals: p.crystals,
    soulFire: p.soulFire,
    hpLow: !p.isGhost && p.hp <= HP_LOW,
    drunkMax: !p.isGhost && p.drunk >= DRUNK_MAX,
    reviveSoon: p.isGhost && p.soulFire >= SOUL_REVIVE,
    taverns: p.tavernCount,
    items: p.itemCount,
    majors: p.majorCount,
    hasRelic: p.relic !== null,
  };
}

/** 依座位順序排好的玩家卡 */
export const cardModels = (g: PublicGameView): CardModel[] =>
  [...g.players].sort((a, b) => a.seatIndex - b.seatIndex).map((p) => cardModel(p, g));

export function marketName(m: MarketSlot): string {
  if (m.kind === 'RELIC') return RELIC_BY_ID[m.templateId as keyof typeof RELIC_BY_ID]?.name ?? '';
  return ITEM_BY_ID[m.templateId]?.name ?? '';
}

export function constellationText(g: PublicGameView) {
  const c = CONSTELLATION_BY_ID[g.constellation.active];
  return {
    name: c.name,
    cardName: c.cardName,
    count: S.constellationCount(g.constellation.revealedCount, g.constellation.total),
    positive: c.positive.text,
    negative: c.negative.text,
  };
}

/** 右下回合資訊：「某某的回合」與目前階段 */
export function turnInfo(g: PublicGameView): { title: string; sub: string } {
  const name = (id: string) => g.players.find((p) => p.id === id)?.nickname ?? '';
  if (g.result) return { title: S.gameOver, sub: '' };
  const w = g.waiting;
  let sub: string;
  if (g.duel) sub = S.duelVs(name(g.duel.attackerId), name(g.duel.defenderId));
  else if (w.kind === 'FREE_ACTION') sub = S.waitFree;
  else if (w.kind === 'DECISION') sub = S.waitDecision;
  else if (w.kind === 'FATE_FLOWING') sub = S.waitFate;
  else if (w.kind === 'DUEL') sub = S.waitDuel;
  else sub = S.waitNone;
  if (g.isFinalRound) sub = `${S.finalRound}・${sub}`;
  if (g.round) sub = `${S.round(g.round)}・${sub}`;
  return { title: S.turnOf(name(g.turnOwnerId)), sub };
}

/** 主畫面用得到的圖，全部是公開資訊 */
/** 大廳裡已選角色的頭像 */
export const lobbyArt = (v: PublicView): string[] =>
  (v.lobby?.seats ?? []).flatMap((s) => (s.pickedRole ? [avatarArt(s.pickedRole)] : []));

export const publicArt = (g: PublicGameView): string[] => [
  ...Object.values(ART_BACK),
  BOARD_ART,
  CONSTELLATION_BACK,
  ...BOARD_INDEX.tiles.map((t) => tileArt(t.type, t.name)),
  ...g.players.flatMap((p) => (p.roleId ? [avatarArt(p.roleId)] : [])),
  ...g.blackMarket.map((m) => artPath(m.templateId)),
  ...g.players.flatMap((p) => p.publicMajors.map((m) => artPath(m.templateId))),
];
