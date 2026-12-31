/** 公開與私有投影（規格書 §4.5）。手機與大螢幕只靠這些資料畫面，不計算規則。 */
import type { AvailableActions } from './actions.ts';
import type { DecisionRequest } from './decision.ts';
import type {
  ConstellationId,
  DieType,
  MinigameId,
  Orientation,
  ReactionPref,
  RelicId,
  RoleId,
  VictoryType,
} from './enums.ts';
import type { HouseRulesConfig } from './house-rules.ts';

export interface StatusPublic {
  id: string;
  label: string;
  /** 例：神罰的祭司、結盟對象 */
  sourcePlayerId?: string;
}

export interface PlayerPublic {
  id: string;
  nickname: string;
  seatIndex: number;
  roleId: RoleId | null;
  isHost: boolean;
  connected: boolean;
  /** 離線時才有：斷線當下的伺服器時間，畫面用來顯示已等多久 */
  offlineSince?: number;
  /** 全自動代行中（規格書 §13.5） */
  bot: boolean;
  tileId: number;
  isGhost: boolean;
  hp: number;
  maxHp: number;
  drunk: number;
  crystals: number;
  soulFire: number;
  itemCount: number;
  majorCount: number;
  /** 已公開的大牌（審判保留、女祭司逆位） */
  publicMajors: { instanceId: string; templateId: string; orientation: Orientation }[];
  relic: {
    relicId: RelicId;
    escortMode: 'DIRECT' | 'CHECKPOINT';
    passedTempleCheckpoint: boolean;
  } | null;
  statuses: StatusPublic[];
  score: number;
  skillUsedThisLap: boolean;
  tavernCount: number;
  /** 同區兩間都擁有的街區 */
  fullDistricts: string[];
  joinedMidgame: boolean;
}

export interface MarketSlot {
  /** 道具實例或聖物 ID */
  id: string;
  kind: 'ITEM' | 'RELIC';
  templateId: string;
  price: number;
}

export interface DicePublic {
  rollerId: string;
  moverId: string;
  die: DieType;
  stage: 'PRE_ROLL' | 'ROLLED' | 'POST_ROLL' | 'DONE';
  raw: number | null;
  final: number | null;
  /** 已套用的道具紀錄，例如「盜運骰：7 → 2」 */
  steps: { text: string }[];
}

export interface DuelPublicState {
  duelId: string;
  attackerId: string;
  defenderId: string;
  mode: 'NORMAL' | 'HONOR' | 'POWER' | 'GHOST';
  stage: 'PICK' | 'PLAY' | 'REPORT' | 'VERDICT' | 'ROLLOFF' | 'DONE';
  minigame: MinigameId | null;
  minigameTitle: string;
  minigameRules: string;
  /** 由伺服器擲骰的小遊戲（骰子對決、騙子骰）與平手擲 D8 的點數；騙子骰開杯前為 null */
  dice: { attacker: number | null; defender: number | null } | null;
  reported: { attacker: boolean; defender: boolean };
  tieCount: number;
  adjudicatorId: string | null;
  winnerId: string | null;
  /** 輸贏的結果說明；只算公開看得到的加減，不透露手上的反應道具。由伺服器填 */
  stakes?: string;
}

export interface LogEntry {
  seq: number;
  text: string;
  tone: 'INFO' | 'GOOD' | 'BAD';
  /** 點開可看卡面原文 */
  card?: {
    kind: 'MINOR' | 'MAJOR' | 'ITEM' | 'RELIC' | 'CONSTELLATION';
    templateId: string;
    orientation?: Orientation;
  };
}

export interface FinalScoreEntry {
  playerId: string;
  nickname: string;
  crystals: number;
  tavernValue: number;
  relicValue: number;
  total: number;
  drunk: number;
  isGhost: boolean;
  rank: number;
}

export interface GameStatsSummary {
  durationText: string;
  turnText: string;
  duelCount: number;
  totalDrinks: number;
  topDrinkers: { playerIds: string[]; value: number };
  topBlackouts: { playerIds: string[]; value: number };
  perPlayer: Record<
    string,
    { drinks: number; blackouts: number; deaths: number; duelsWon: number; duelsLost: number }
  >;
  partial: boolean;
}

export interface GameResult {
  victoryType: VictoryType;
  winnerIds: string[];
  scoreboard: FinalScoreEntry[];
  stats: GameStatsSummary;
}

/** 賭場開局後逐一詢問跟注的公開狀況（§7.5）；問完就沒有 */
export interface CasinoPublic {
  hostId: string;
  bet: number;
  /** 開局者以外的人，依詢問順序，亡魂排最後 */
  others: { playerId: string; status: CasinoStatus }[];
}
/** CANNOT＝晶石不夠跟；GHOST＝亡魂不參加；WAITING＝還沒輪到 */
export type CasinoStatus = 'JOINED' | 'DECLINED' | 'CANNOT' | 'ASKING' | 'WAITING' | 'GHOST';

export interface PublicGameView {
  turnOwnerId: string;
  turnStep: string;
  actionCount: number;
  /** 目前是第幾輪（從 1 起）；由伺服器填 */
  round?: number;
  /** 下一個行動的玩家（跳過這次要暫停的人）；最後一輪沒有下一位時省略。由伺服器填 */
  nextPlayerId?: string;
  /** 正在詢問跟注時才有；由伺服器填 */
  casino?: CasinoPublic;
  isFinalRound: boolean;
  startingPlayerId: string;
  moon: { position: number; max: number };
  constellation: { active: ConstellationId; revealedCount: number; total: number };
  players: PlayerPublic[];
  taverns: { tileId: number; ownerId: string | null; willProtected: boolean }[];
  traps: number[];
  blackMarket: MarketSlot[];
  droppedRelics: { relicId: RelicId; tileId: number }[];
  deckCounts: { minor: number; major: number; item: number };
  dice: DicePublic | null;
  duel: DuelPublicState | null;
  /** 目前在等什麼。私下決策只顯示 FATE_FLOWING，不透露是誰（規格書 §6.3、§6.7） */
  waiting:
    | { kind: 'FREE_ACTION'; playerId: string; window: 'A' | 'B' }
    | {
        kind: 'DECISION';
        playerId: string;
        prompt: string;
        /** 公開決策的倒數（§11.3）：伺服器時間的到期點與總時長；由伺服器填 */
        deadline?: { endsAt: number; totalMs: number };
        /** 這個決定是偷看命運之牌（§12.3）：只說誰在看，看到什麼只給本人；由伺服器填 */
        peek?: boolean;
      }
    | { kind: 'FATE_FLOWING' }
    | { kind: 'DUEL' }
    | { kind: 'NONE' };
  /** 斷片代理：誰替誰決定 */
  proxy: { responderId: string; subjectId: string } | null;
  result: GameResult | null;
}

export interface LobbySeat {
  playerId: string;
  nickname: string;
  seatIndex: number;
  isHost: boolean;
  connected: boolean;
  pickedRole: RoleId | null;
}

export interface PublicView {
  phase: 'LOBBY' | 'IN_GAME' | 'RESUME_LOBBY' | 'GAME_OVER';
  paused: boolean;
  /**
   * 這次暫停開始的伺服器時間（§13.8 暫停時長）；未暫停時為 null。
   * 客戶端以 S2C_SERVER_INFO.serverTime 校正時差。
   */
  pausedSince?: number | null;
  /** 按下暫停的玩家；從大螢幕按的，或接續存檔後的暫停則省略 */
  pausedBy?: string;
  /** 等房主回覆的中途加入申請（§13.11）；沒有時省略 */
  joinRequests?: { nickname: string; expiresAt: number }[];
  /** 這一局的戰績已寫入資料庫（§13.7） */
  recordsSaved?: boolean;
  screenOnline: boolean;
  houseRules: HouseRulesConfig;
  lobby: {
    /** 未入座的連線為 null */
    roomPin: string | null;
    joinUrls: string[];
    seats: LobbySeat[];
    canStart: boolean;
    startBlockReason: string | null;
    /** round、playedMs（扣掉暫停）、moon：舊存檔沒有記錄時省略 */
    resumable: {
      saveId: string;
      savedAt: number;
      nicknames: string[];
      round?: number;
      playedMs?: number;
      moon?: { position: number; max: number };
    }[];
    /** 以目前人數開局時的月相上限與起始晶石（末位較多；角色加減另計） */
    setup?: { moonMax: number; crystals: number; lastSeatCrystals: number };
  } | null;
  game: PublicGameView | null;
  log: LogEntry[];
  endCountdown: { endsAt: number } | null;
  /** 存檔恢復集結：等待歸位的座位 */
  resumeWaiting: { seatIndex: number; nickname: string; connected: boolean }[] | null;
  /**
   * 伺服器公告（大螢幕公開顯示）：換機、暫代房主、撤銷、伺服器擲骰裁決等。
   * 只保留最近幾則，seq 遞增；客戶端以 seq 判斷是否為新公告。沒有時省略。
   */
  notices?: Notice[];
  /** 存檔狀況（§13.7）：寫入失敗，或磁碟可用空間不足。正常時省略 */
  storageWarning?: 'SAVE_FAILED' | 'LOW_DISK';
}

export interface Notice {
  seq: number;
  kind: 'SEAT_TAKEOVER' | 'HOST_DELEGATE' | 'UNDO' | 'AUTO_VERDICT' | 'PIN_RESET' | 'BOT_SEAT';
  text: string;
  at: number;
}

export type DuelReport = 'ATTACKER' | 'DEFENDER' | 'TIE';
/** 只給裁決者 */
export interface DuelVerdictRequest {
  duelId: string;
  attackerId: string;
  defenderId: string;
  /** 雙方各自回報誰贏；還沒回報是 null */
  reports?: { attacker: DuelReport | null; defender: DuelReport | null };
}

export interface PrivateView {
  playerId: string;
  seatIndex: number;
  isHost: boolean;
  items: { instanceId: string; templateId: string }[];
  /** 盲蓋大牌：未公開時本人也不知道牌面（templateId 為 null） */
  majors: {
    instanceId: string;
    isPublic: boolean;
    templateId: string | null;
    orientation: Orientation | null;
  }[];
  reactionPrefs: Record<string, ReactionPref>;
  available: AvailableActions | null;
  decision: DecisionRequest | null;
  /** 騙子骰：只給本人的點數 */
  liarDie: number | null;
  log: LogEntry[];
  /** 房主專用：等待核准的中途加入、待裁決的對決 */
  host: {
    joinRequests: { requestId: string; nickname: string; expiresAt: number }[];
    duelVerdict: DuelVerdictRequest | null;
    seatStatus: {
      seatIndex: number;
      playerId: string;
      nickname: string;
      connected: boolean;
      bot: boolean;
    }[];
    /** 玩家的暫停請求（§13.8），最新在後；房主暫停或繼續後清空。沒有時省略 */
    pauseRequests?: { playerId: string; nickname: string; at: number }[];
    /** 大廳中表示不喝酒的玩家暱稱（C2S_NO_ALCOHOL）；只在含酒精的模式帶出，沒有時省略 */
    noAlcohol?: string[];
  } | null;
  /** 非房主的對決裁決者（房主是當事人時） */
  duelVerdict: DuelVerdictRequest | null;
  /**
   * 房主要撤銷你的上一個動作，請你同意或拒絕（§13.6）；動作者離線時改給房主。
   * 以 C2S_UNDO_RESPONSE 回覆。沒有請求時省略。
   */
  undoRequest?: { requestId: string; actionText: string } | null;
}
