/**
 * 規則引擎狀態（規格書 §8）。所有欄位都必須能 JSON 序列化（INV-08）：不放 Map、Set、函式、class。
 */
import type {
  ConstellationId,
  DecisionKind,
  DecisionOption,
  DieType,
  HouseRulesConfig,
  Orientation,
  ReactionPref,
  RelicId,
  RoleId,
  StatKind,
  VictoryType,
} from '@tavern/protocol';

export type PlayerId = string;

export type StatusId =
  | 'PAUSED' // 下次行動暫停
  | 'MONASTERY' // 修道院：不會成為對決對手（聖物持有者除外）
  | 'DUEL_SHIELD' // 蒙眼止戈、鳴金收兵：不會成為任何對決的對手（對持有者也有效）
  | 'NO_DUEL_INITIATE' // 蒙眼止戈：不能發起對決
  | 'HERMIT' // 隱者：不會成為任何效果的目標
  | 'DIVINE_JUDGEMENT' // 祭司神罰：下次抽塔羅由祭司偷看並決定轉向
  | 'RUMOR' // 吟遊詩人謠言：下次移動骰由詩人擲
  | 'ALLY' // 戀人結盟：互不對決、陪喝
  | 'NO_DRINK' // 聖杯國王：取消這一輪接下來要喝的酒
  | 'STEADFAST' // 權杖七：對決落敗時生命損失減 2
  | 'GUARD_WEALTH' // 錢幣四：晶石與道具不會被奪走，但不能購買
  | 'PRIESTESS_PEEK' // 女祭司正位：抽塔羅可先偷看再決定轉向
  | 'WRAITH_CHAINED'; // 怨靈鎖鏈：下次移動 −3（最少 1）

export type Expiry =
  | { kind: 'SUBJECT_NEXT_TURN_START' }
  | { kind: 'SOURCE_NEXT_TURN_START' }
  | { kind: 'NEXT_CONSTELLATION' }
  | { kind: 'ON_TRIGGER' };

export interface StatusInstance {
  statusId: StatusId;
  sourcePlayerId?: string;
  expires: Expiry;
}

export interface PlayerState {
  id: PlayerId;
  nickname: string;
  seatIndex: number;
  roleId: RoleId;
  isHost: boolean;
  tileId: number;
  isGhost: boolean;
  hp: number;
  maxHp: number;
  drunkenness: number;
  crystals: number;
  soulFire: number;
  ghostActionCount: number;
  skillUsedThisLap: boolean;
  bardSongUsesThisLap: number;
  statuses: StatusInstance[];
  joinedMidgame: boolean;
}

export interface TarotInstance {
  instanceId: string;
  templateId: string;
  orientation: Orientation;
  isPublic: boolean;
}
export interface ItemInstance {
  instanceId: string;
  templateId: string;
}
export interface RelicState {
  relicId: RelicId;
  escortMode: 'DIRECT' | 'CHECKPOINT' | null;
  passedTempleCheckpoint: boolean;
}

export type CardZone =
  | { zone: 'MINOR_DECK' }
  | { zone: 'MINOR_DISCARD' }
  | { zone: 'MAJOR_DECK' }
  | { zone: 'MAJOR_DISCARD' }
  | { zone: 'ITEM_DECK' }
  | { zone: 'ITEM_DISCARD' }
  | { zone: 'BLACK_MARKET' }
  | { zone: 'HAND_ITEM'; playerId: string }
  | { zone: 'HAND_MAJOR'; playerId: string }
  | { zone: 'RESOLVING'; ownerId: string }
  | { zone: 'RELIC_HELD'; playerId: string }
  | { zone: 'RELIC_DROPPED'; tileId: number; switchesElapsed: number }
  | { zone: 'REMOVED' };

/** 效果堆疊上的一格。op 決定由哪個執行函式處理；answer 是玩家對這一格決策的回應 */
export interface Frame {
  op: string;
  answer?: string[];
  [key: string]: unknown;
}

export interface DecisionData {
  decisionId: string;
  responderPlayerId: string;
  subjectPlayerId: string;
  kind: DecisionKind;
  prompt: string;
  options: DecisionOption[];
  pick: { min: number; max: number };
  excluded?: { id: string; reason: string }[];
  defaultOptionId: string;
  peek?: boolean;
  public: boolean;
  /** 反應道具與擲骰道具的詢問：大螢幕只顯示「命運流轉中」 */
  secret: boolean;
}

export type Pending =
  | { kind: 'DECISION'; request: DecisionData; frame: Frame }
  | { kind: 'FREE_ACTION'; playerId: PlayerId; window: 'A' | 'B' }
  | { kind: 'DUEL'; duelId: string };

export interface DiceRoll {
  rollerId: PlayerId;
  /** 擲骰前道具由誰決定（謠言時是吟遊詩人） */
  moverId: PlayerId;
  die: DieType;
  raw: number | null;
  final: number | null;
  /** 雙生骰的另一顆、爆擊骰的加擲等，只做紀錄 */
  steps: string[];
  preUsedBy: PlayerId[];
  postUsedBy: PlayerId[];
  royal: boolean;
  decree: boolean;
  twin: boolean;
  crit: boolean;
  /** 被護符骰取消的道具 */
  cancelled: string[];
}

export interface DiceWindow {
  id: string;
  purpose: 'MOVE' | 'CASINO' | 'DUEL' | 'CARD' | 'SAGITTARIUS';
  /** 是否為比較（可用盜運骰） */
  comparison: boolean;
  rolls: DiceRoll[];
  stage: 'PRE_ROLL' | 'ROLLED' | 'POST_ROLL' | 'DONE';
  /** 擲骰後一輪的處理順序（玩家 ID），從發起者開始 */
  postOrder: PlayerId[];
  postIndex: number;
  starterId: PlayerId;
}

export interface DuelState {
  duelId: string;
  attackerId: PlayerId;
  defenderId: PlayerId;
  mode: 'NORMAL' | 'HONOR' | 'POWER' | 'GHOST';
  /** 選小遊戲的方式 */
  pick:
    | { kind: 'ROLL' }
    | { kind: 'CHOOSER'; playerId: PlayerId }
    | { kind: 'ROLL_TWO'; playerId: PlayerId };
  stage: 'PRE_ITEMS' | 'PICK' | 'PLAY' | 'REPORT' | 'VERDICT' | 'ROLLOFF' | 'DONE';
  minigame: number | null;
  rolledOptions: number[];
  reports: {
    attacker: 'ATTACKER' | 'DEFENDER' | 'TIE' | null;
    defender: 'ATTACKER' | 'DEFENDER' | 'TIE' | null;
  };
  tieCount: number;
  dice: { attacker: number | null; defender: number | null } | null;
  liarOpen: boolean;
  winnerId: PlayerId | null;
  /** 卡牌寫明的額外獎懲 */
  extra: {
    loserExtraHp: number; // 寶劍王牌 +1、寶劍騎士逆位（發起者落敗時）
    loserExtraHpIfAttackerLoses: number;
    winnerStealsCrystals: number; // 寶劍五 2、裁罪 1
    winnerTakesFromLoser: number; // 寶劍國王：勝者從敗者拿 2
    attackerDrinksAlways: number; // 寶劍五：無論輸贏你都喝 1
  };
  knives: PlayerId[]; // 飛刀
  whetstones: PlayerId[]; // 磨刀石
  preItemsAsked: PlayerId[];
  sourceText: string;
}

export interface GameStats {
  startedAt: number;
  pausedMs: number;
  actionCount: number;
  duelCount: number;
  perPlayer: Record<
    string,
    { drinks: number; blackouts: number; deaths: number; duelsWon: number; duelsLost: number }
  >;
  partial: boolean;
}

export interface TurnState {
  playerId: PlayerId;
  majorPlayed: boolean;
  /** 本次移動已發起過對決（牡羊負面不再發起） */
  duelThisMove: boolean;
  /** 已使用的連鎖移動次數（上限 1） */
  chainUsed: number;
  /** 移動已執行（時段 B） */
  moved: boolean;
  paused: boolean;
  ghost: boolean;
  /** 吟遊詩人勸酒歌：本次移動已發動 */
  bardSongThisMove: boolean;
  instructionCount: number;
  /** 正在結算格子效果的層數；此時發生的移動算連鎖（通用規則 6） */
  inTile: number;
  /** 經過效果結算中：位移延後到停留效果之後（通用規則 18） */
  deferMoves: boolean;
  deferred: Frame[];
  /** 最近一次移動經過的玩家（戰車正位等使用） */
  lastPassedPlayers: PlayerId[];
  /** 牡羊負面：移動擲出 1，結算完停留格後和最近的玩家對決 */
  ariesDuelPending: boolean;
  /** 這位玩家推進月相到終點：行動結束後切換星座 */
  switchPending: boolean;
}

export interface GameState {
  schemaVersion: 3;
  gameId: string;
  phase: 'IN_TURN' | 'GAME_OVER';
  turnStep: string;
  rng: { algo: 'sfc32'; s: [number, number, number, number] };
  playerCount: number;
  turnOrder: PlayerId[];
  startingPlayerId: PlayerId;
  turnOwnerId: PlayerId;
  isFinalRound: boolean;
  eliminationCandidateId: PlayerId | null;
  moon: { position: number; max: number };
  constellations: { deck: ConstellationId[]; revealed: ConstellationId[]; active: ConstellationId };
  players: Record<PlayerId, PlayerState>;
  taverns: Record<string, { ownerId: PlayerId | null; willProtected: boolean }>;
  traps: { tileId: number; ownerId: PlayerId }[];
  tarot: Record<string, TarotInstance>;
  items: Record<string, ItemInstance>;
  relics: Record<RelicId, RelicState>;
  zones: Record<string, CardZone>;
  decks: {
    minor: string[];
    minorDiscard: string[];
    major: string[];
    majorDiscard: string[];
    item: string[];
    itemDiscard: string[];
    blackMarket: string[];
  };
  turn: TurnState;
  dice: DiceWindow | null;
  duel: DuelState | null;
  pending: Pending | null;
  effectStack: Frame[];
  stats: GameStats;
  houseRules: HouseRulesConfig;
  reactionPrefs: Record<PlayerId, Record<string, ReactionPref>>;
  seq: { decision: number; duel: number; dice: number; event: number };
  result: { victoryType: VictoryType; winnerIds: PlayerId[] } | null;
}

/** onlyFor：只送給這位玩家的私人事件（不進公開紀錄） */
export type GameEvent = { seq: number; onlyFor?: PlayerId } & (
  | { t: 'TURN_START'; playerId: PlayerId }
  | { t: 'MOON'; position: number; max: number }
  | { t: 'MOVE'; playerId: PlayerId; path: number[]; kind: 'STEP' | 'PLACE' }
  | { t: 'STAT'; playerId: PlayerId; stat: StatKind; from: number; to: number }
  | { t: 'DRINK'; playerId: PlayerId; amount: number }
  | {
      t: 'TAROT';
      drawerId: PlayerId;
      templateId: string;
      orientation: Orientation;
      deck: 'MINOR' | 'MAJOR';
    }
  | { t: 'DRAW_HIDDEN'; deck: 'MINOR' | 'MAJOR' | 'ITEM'; playerId: PlayerId; remaining: number }
  | { t: 'ITEM_GAIN'; playerId: PlayerId; templateId: string }
  | { t: 'ITEM_USED'; playerId: PlayerId; templateId: string }
  | { t: 'DICE'; rollerId: PlayerId; die: DieType; raw: number; final: number; steps: string[] }
  | { t: 'FATE_FLOWING' }
  | { t: 'CONSTELLATION'; to: ConstellationId }
  | { t: 'DUEL_START'; attackerId: PlayerId; defenderId: PlayerId; minigame: number | null }
  | { t: 'DUEL_END'; winnerId: PlayerId; loserId: PlayerId }
  | { t: 'TAVERN'; tileId: number; ownerId: PlayerId | null }
  | { t: 'MARKET' }
  | {
      t: 'RELIC';
      relicId: RelicId;
      change: 'BOUGHT' | 'DROPPED' | 'PICKED_UP' | 'RETURNED';
      playerId?: PlayerId;
      tileId?: number;
    }
  | { t: 'DEATH'; playerId: PlayerId }
  | { t: 'REVIVE'; playerId: PlayerId }
  | { t: 'BLACKOUT'; playerId: PlayerId }
  | {
      t: 'TEXT';
      text: string;
      tone: 'INFO' | 'GOOD' | 'BAD';
      card?: {
        kind: 'MINOR' | 'MAJOR' | 'ITEM' | 'RELIC' | 'CONSTELLATION';
        templateId: string;
        orientation?: Orientation;
      };
    }
  | {
      t: 'PEEK';
      playerId: PlayerId;
      title: string;
      cards: {
        kind: 'MINOR' | 'MAJOR' | 'ITEM' | 'CONSTELLATION' | 'RELIC';
        templateId: string;
        orientation?: Orientation;
      }[];
    }
  | { t: 'SEE_HAND'; playerId: PlayerId; targetId: PlayerId; templateIds: string[] }
  | { t: 'GAME_OVER'; victoryType: VictoryType; winnerIds: PlayerId[] }
);
export type GameEventBody = GameEvent extends infer E
  ? E extends GameEvent
    ? Omit<E, 'seq'>
    : never
  : never;

/** 引擎動作（規格書 §5.1）：玩家行動、決策回應、對決回報、系統事件 */
export type EngineAction =
  | { type: 'PLAYER_ACTION'; playerId: PlayerId; action: import('@tavern/protocol').PlayerAction }
  | { type: 'DECIDE'; playerId: PlayerId; decisionId: string; optionIds: string[] }
  | { type: 'TIMEOUT'; decisionId: string }
  | {
      type: 'DUEL_REPORT';
      playerId: PlayerId;
      duelId: string;
      winner: 'ATTACKER' | 'DEFENDER' | 'TIE';
    }
  | { type: 'DUEL_OPEN_CUPS'; playerId: PlayerId; duelId: string }
  | { type: 'DUEL_VERDICT'; duelId: string; winner: 'ATTACKER' | 'DEFENDER' | 'REMATCH' | 'RANDOM' }
  | { type: 'DUEL_AUTO'; duelId: string }
  /** 只有一方回報、等太久（§10.4）：改由裁決者決定 */
  | { type: 'DUEL_REPORT_TIMEOUT'; duelId: string }
  | { type: 'SET_REACTION_PREFS'; playerId: PlayerId; prefs: Record<string, ReactionPref> }
  | { type: 'END_GAME_EARLY' }
  | {
      type: 'PLAYER_JOIN';
      playerId: PlayerId;
      nickname: string;
      insertAfterPlayerId?: PlayerId;
      roleId?: RoleId;
    };
