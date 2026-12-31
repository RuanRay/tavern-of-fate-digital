/** 每種 VisualAction 在大螢幕上演什麼（任務 P3-02）。只把公開資料換成文字，不依賴 Phaser。 */
import {
  BOARD_INDEX,
  CONSTELLATION_BY_ID,
  ITEM_BY_ID,
  MINIGAME_BY_ID,
  RELIC_BY_ID,
  tarotTemplate,
} from '@tavern/catalog';
import type { HouseRulesConfig, PublicGameView, VisualAction } from '@tavern/protocol';
import { ART_BACK, artPath, CONSTELLATION_BACK, screenStrings as S } from '@tavern/ui-tokens';

export type Tone = 'INFO' | 'GOOD' | 'BAD';
export type Effect =
  | {
      type: 'banner';
      title: string;
      sub: string;
      headline?: string;
      lines?: { line: string; label?: string; tone?: Tone }[];
      tone: Tone;
      ms: number;
      /** 要一起秀出來的公開牌圖 */
      art?: string;
      /** 星座牌：寫在卡背上的星座名 */
      star?: string;
      /** 頭像：玩家 id */
      who?: string;
      /** 寶石裡的大點數 */
      gem?: number;
      duel?: { attackerId: string; defenderId: string; name: string; rules: string };
    }
  /** 玩家卡上的提示；有 drink（杯數）時改成中央大面板 */
  | {
      type: 'float';
      playerId: string;
      text: string;
      tone: Tone;
      ms: number;
      drink?: number;
      note?: string;
    }
  /** ms 是每走一格的時間 */
  | { type: 'walk'; playerId: string; path: number[]; ms: number }
  /** 公開牌：中央翻面，翻完停 holdMs */
  | {
      type: 'flip';
      title: string;
      sub: string;
      art: string;
      reversed: boolean;
      flipMs: number;
      holdMs: number;
    }
  /** 私人牌：不翻面飛向玩家卡，只帶牌庫種類與剩餘張數，沒有牌面 */
  | { type: 'fly'; playerId: string; label: string; sub: string; back: string }
  | { type: 'none' };

/** 停留時間（毫秒）：坐在沙發上的人要來得及抬頭看完 */
const BRIEF = 1200;
const SHORT = 1800;
const LONG = 3000;
/** 要讀一段說明的：道具、星座、聖物、對決 */
const READ = 4500;
const PLACE = 700;
const STEP = 180;
export const FLIP_MS = 400;
export const HOLD_MS = 3500;
export const FLY = { show: 800, move: 500, label: 1200 };

type Theme = HouseRulesConfig['penaltyTheme'];

const banner = (title: string, sub = '', tone: Tone = 'INFO', ms = SHORT): Effect => ({
  type: 'banner',
  title,
  sub,
  tone,
  ms,
});

type Names = (playerId: string) => string;
type Context = { game: PublicGameView; theme: Theme };
type Table = {
  [K in VisualAction['kind']]: (a: VisualAction & { kind: K }, name: Names, ctx: Context) => Effect;
};

const STAT_LABEL = {
  HP: S.statHp,
  DRUNK: S.statDrunk,
  CRYSTALS: S.statCrystal,
  SOUL_FIRE: S.statSoul,
};

const EFFECTS: Table = {
  TURN_START: (a, name) => ({ ...banner(S.turnOf(name(a.playerId))), who: a.playerId }),
  MOON_ADVANCE: (a) => banner(S.moon, S.moonValue(a.position, a.max), 'INFO', BRIEF),
  MOVE_TOKEN: (a) => ({ type: 'walk', playerId: a.playerId, path: a.path, ms: STEP }),
  PLACE_TOKEN: (a) => ({ type: 'walk', playerId: a.playerId, path: [a.tileId], ms: PLACE }),
  STAT_CHANGE: (a) => ({
    type: 'float',
    playerId: a.playerId,
    text: S.change(STAT_LABEL[a.stat], a.from, a.to),
    // 醉意減少是好事，其他數值增加是好事
    tone: (a.stat === 'DRUNK' ? a.to < a.from : a.to > a.from) ? 'GOOD' : 'BAD',
    ms: BRIEF,
  }),
  REVEAL_TAROT: (a, name) => {
    const card = tarotTemplate(a.templateId);
    const up = a.orientation === 'UPRIGHT';
    const face = up ? card.upright : card.reversed;
    const side = up ? S.tarotUpright : S.tarotReversed;
    return {
      type: 'flip',
      title: `${card.name}（${side}）`,
      sub: `${name(a.drawerId)}・${face.text}`,
      art: artPath(a.templateId),
      reversed: !up,
      flipMs: FLIP_MS,
      holdMs: HOLD_MS,
    };
  },
  DRAW_HIDDEN: (a) => ({
    type: 'fly',
    playerId: a.playerId,
    label: S.gotCard(S.deckName[a.deck] ?? ''),
    sub: S.deckRemaining(a.remaining),
    back: a.deck === 'ITEM' ? ART_BACK.item : ART_BACK.tarot,
  }),
  DICE: (a, name) => ({
    ...banner(S.diceRoll(name(a.rollerId), a.die), '', 'INFO', LONG),
    who: a.rollerId,
    gem: a.final,
    lines: [
      ...(a.raw === a.final ? [] : [{ line: S.diceResult(a.raw, a.final) }]),
      ...a.steps.map((s) => ({ line: s.text })),
    ],
  }),
  FATE_FLOWING: (a) => banner(S.waitFate, '', 'INFO', a.ms),
  CONSTELLATION_SWITCH: (a) => {
    const c = CONSTELLATION_BY_ID[a.to];
    return {
      ...banner(S.moonFull, '', 'INFO', READ),
      art: CONSTELLATION_BACK,
      star: c.name,
      headline: c.cardName,
      lines: [
        { line: S.seasonOf(c.name) },
        { line: c.positive.text, label: S.upright, tone: 'GOOD' },
        { line: c.negative.text, label: S.reversed, tone: 'BAD' },
      ],
    };
  },
  DUEL_BANNER: (a) => {
    const game = a.minigame === null ? undefined : MINIGAME_BY_ID[String(a.minigame)];
    const { attackerId, defenderId } = a;
    const [name, rules] = [game?.name ?? '', game?.rules ?? ''];
    return {
      ...banner(S.duelTitle, name, 'INFO', READ),
      duel: { attackerId, defenderId, name, rules },
    };
  },
  ITEM_USED: (a, name) => {
    const item = ITEM_BY_ID[a.templateId];
    return {
      ...banner(S.itemTitle, item?.text ?? '', 'INFO', READ),
      headline: S.itemUsed(name(a.playerId), item?.name ?? ''),
      who: a.playerId,
      art: artPath(a.templateId),
    };
  },
  TAVERN_OWNER: (a, name) =>
    banner(
      BOARD_INDEX.tiles[a.tileId]?.name ?? '',
      a.ownerId === null ? S.tavernVacant : S.tavernTaken(name(a.ownerId)),
    ),
  MARKET_REFILL: () => banner(S.marketRefill),
  RELIC: (a, name) => {
    const relic = RELIC_BY_ID[a.relicId];
    const who = a.playerId ? name(a.playerId) : '';
    return {
      ...banner(S.relicTitle, '', 'INFO', READ),
      headline: relic.name,
      lines: [
        { line: [who, S.relicChange[a.change]].filter(Boolean).join('・') },
        { line: relic.holdEffect },
      ],
      art: artPath(a.relicId),
      ...(a.playerId ? { who: a.playerId } : {}),
    };
  },
  // 喝酒提示跟房規走（§14）；代行座位不喝（§13.5）
  DRINK: (a, name, { game, theme }) => {
    if (theme === 'PURE_BOARDGAME') return { type: 'none' };
    const who = name(a.playerId);
    const bot = game.players.find((p) => p.id === a.playerId)?.bot;
    const say = theme === 'NON_ALCOHOL_PARTY' ? S.drinkSoft : S.drink;
    return {
      type: 'float',
      playerId: a.playerId,
      text: bot ? S.drinkBot(who) : say(who, a.amount),
      tone: 'BAD',
      ms: bot ? BRIEF : LONG,
      ...(bot ? {} : { drink: a.amount }),
      ...('note' in a ? { note: String(a.note) } : {}),
    };
  },
  TOAST: (a) => banner(a.text, '', a.tone, LONG),
  PLAYER_DIED: (a, name) => ({
    ...banner(S.diedTitle, S.died(name(a.playerId)), 'BAD', LONG),
    who: a.playerId,
  }),
  PLAYER_REVIVED: (a, name) => ({
    ...banner(S.revivedTitle, S.revived(name(a.playerId)), 'GOOD', LONG),
    who: a.playerId,
  }),
  BLACKOUT: (a, name) => ({
    ...banner(S.blackoutTitle, S.blackout(name(a.playerId)), 'BAD', LONG),
    who: a.playerId,
  }),
  GAME_OVER: () => banner(S.gameOver, '', 'INFO', LONG),
};

/** 一段演出最長播多久：要短於伺服器等 ACK 的 25 秒（§11.4），否則手機會比大螢幕先知道結果 */
export const SCRIPT_MAX_MS = 23_000;

/** 喝酒後面緊跟的「某某喝 n（原因）」併進喝酒面板，不必連跳兩次 */
export function tidy(actions: VisualAction[], theme?: Theme): VisualAction[] {
  if (theme === 'PURE_BOARDGAME') return actions;
  return actions.flatMap((a, i) => {
    const [before, after] = [actions[i - 1], actions[i + 1]];
    const reason = (x?: VisualAction) =>
      x?.kind === 'TOAST' ? /喝 \d+（(.+)）$/.exec(x.text)?.[1] : undefined;
    if (before?.kind === 'DRINK' && reason(a)) return [];
    const note = a.kind === 'DRINK' ? reason(after) : undefined;
    return [note ? { ...a, note } : a];
  });
}

/** 一個演出分成幾步、每步多久 */
export function stepsOf(e: Effect): number[] {
  if (e.type === 'walk') return e.path.map(() => e.ms);
  if (e.type === 'flip') return [e.flipMs / 2, e.flipMs / 2 + e.holdMs];
  if (e.type === 'fly') return [FLY.show + FLY.move, FLY.label];
  return e.type === 'none' ? [] : [e.ms];
}

/** 整段（含鏡頭移動）超過上限時，每個步驟要乘上的比例 */
export function paceOf(
  actions: VisualAction[],
  game: PublicGameView,
  theme?: Theme,
  cameraMs = 0,
): number {
  const total = actions
    .flatMap((a) => stepsOf(effectOf(a, game, theme)))
    .reduce((sum, ms) => sum + ms, cameraMs);
  return Math.min(1, SCRIPT_MAX_MS / total);
}

export function effectOf(
  action: VisualAction,
  game: PublicGameView,
  theme: Theme = 'ALCOHOL_STANDARD',
): Effect {
  const name: Names = (id) => game.players.find((p) => p.id === id)?.nickname ?? '';
  const play = EFFECTS[action.kind] as (a: VisualAction, n: Names, c: Context) => Effect;
  return play(action, name, { game, theme });
}
