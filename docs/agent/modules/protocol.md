# 模組：protocol（通訊合約）

**路徑**：`packages/protocol`｜**依賴**：無內部套件｜**狀態**：P1-01 完成後凍結（受保護）

## 職責
- 定義客戶端與伺服器之間所有訊息型別：`ClientToServerEvents`、`ServerToClientEvents`、`CommandResult`、`DecisionRequest`、`VisualAction`、公開／私有投影型別。
- 每個型別附 Zod schema（伺服器用來校驗輸入）與範例 JSON（`fixtures/`，前端開發用）。

## 不負責
- 任何邏輯。只有型別、schema、常數、fixtures。

## 對外介面
- `export type { ... }` 型別；`export const schemas = { ... }`；`fixtures/*.json`。
- Socket.IO 的型別參數：`Server<ClientToServerEvents, ServerToClientEvents>`。

## 修改規則
- 凍結後只能透過「合約變更任務」修改（`01_開發流程.md` §5），PR 標籤 `contract-change`。
- 新增欄位優先用可選欄位；刪除或改名需同時開所有受影響模組的跟進任務。

## 驗收
- 每個訊息型別都有 schema 與至少一份 fixture，fixture 通過 schema 校驗（自動測試）。
- 型別與 schema 一致：以 `z.infer` 推導並在測試中做型別相等斷言。

---

# 規格書摘錄（v2.8，自動產生，勿手改）

> 以下由 `split.py` 從規格書 v2.8 原文擷取，章節編號保留原編號。規格書更新時重新產生。

## 3. 身分、權限與安全

### 3.1 身分與憑證

| 角色 | 憑證 | 取得方式 |
| --- | --- | --- |
| 玩家 | `sessionToken`（128 位元隨機） | 輸入房間 PIN 加入後核發，存於手機 `localStorage` |
| 玩家座位 PIN | 4 位數，由玩家加入時自設 | 用於換機接管與找回座位 |
| 房主 | 玩家身分 + `isHost` 旗標 | 第一位加入者，可轉讓 |
| 大螢幕 | `screenKey`（啟動時產生的一次性密鑰） | 由 Electron 主程序注入大螢幕頁面（MVP：啟動時印在終端機的網址參數）；只接受 `localhost` 連線 |

伺服器將憑證綁定到 WebSocket 連線，之後每則訊息依連線判定身分，**不信任訊息內自稱的身分或角色**。

### 3.2 權限表

| 指令 | 一般玩家 | 房主 | 大螢幕 |
| --- | --- | --- | --- |
| 加入房間、設定暱稱 | ✓ | ✓ | — |
| 輪到自己時的行動（打大牌、擲骰、用道具、用技能） | ✓ | ✓ | — |
| 回應發給自己的決策請求 | ✓ | ✓ | — |
| 回報自己參與的對決結果 | ✓ | ✓ | — |
| 開局、修改房規、轉讓房主、結算後回大廳 | — | ✓ | — |
| 發起換機接管、取消接管 | — | ✓ | — |
| 對決回報不一致時裁決 | 房主為當事人時由指定玩家（§10.4） | ✓ | — |
| 恢復存檔、放棄存檔 | — | ✓ | — |
| 存檔管理（列出、刪除、設定保留天數）、清除全部戰績 | — | ✓ | — |
| 暫停／繼續遊戲、提前結束遊戲 | — | ✓ | — |
| 調整大螢幕音量與靜音 | — | ✓ | ✓（鍵盤 M 鍵靜音） |
| 申請中途加入（尚未入座的手機） | ✓ | — | — |
| 核准或拒絕中途加入 | — | ✓ | — |
| 回報問題 | ✓ | ✓ | ✓（只回傳截圖） |
| 查看、刪除自己的戰績；換手機接上自己的戰績 | ✓ | ✓ | — |
| 重設他人的戰績 PIN（公開顯示） | — | ✓ | — |
| 演出播放完成回報（`C2S_SCRIPT_ACK`） | — | — | ✓ |

不在權限表內的指令一律以 `CommandResult { ok: false, code: 'FORBIDDEN' }` 回應。

### 3.3 隱私原則

- 伺服器只送出「該連線有權看到」的資料（§4.5）。
- 亂數種子與 PRNG 狀態只存在伺服器與存檔，**永不下發**。
- 種子由 `crypto.getRandomValues` 產生；重播時才從存檔讀取。

## 4. 通訊協定

### 4.1 傳輸層與訊息格式

使用 **Socket.IO**（伺服器 `socket.io`、客戶端 `socket.io-client`），以事件名稱作為訊息類型：

```ts
// 客戶端 → 伺服器：一律使用 acknowledgement 回呼取得結果
socket.emit('C2S_ACTION', { clientMsgId, payload }, (res: CommandResult) => { ... });

export type CommandResult =
  | { ok: true; stateVersion: number }
  | { ok: false; code: 'FORBIDDEN' | 'STALE' | 'INVALID' | 'NOT_YOUR_TURN' | 'PAUSED'; message: string };

// 伺服器 → 客戶端
socket.emit('S2C_VIEW', { stateVersion, publicView, privateView });
```

- 憑證在 Socket.IO 連線握手的 `auth` 欄位送出（`{ sessionToken }` 或 `{ screenKey }`），不放在每則訊息中。
- 每個客戶端指令帶 `clientMsgId`（UUID）；伺服器保留最近 200 筆處理結果，重複送達時直接回傳先前結果，不重複執行（例如連點兩下購買、斷線緩衝後重送）。
- **過時判斷以「目標」為準，不以全域版本號**：決策回應帶 `decisionId`，只有該決策仍在等待且回應者正確時才接受；行動指令只檢查「現在是否輪到你、目前階段是否允許此行動」。別人的動作造成的狀態變動不會讓你的合法指令被拒。
- **完整狀態同步**：每次權威狀態改變（並依 §11.4 的演出節奏），伺服器對每個連線送出一次 `S2C_VIEW`，內含該連線可見的完整公開與私有投影。客戶端直接以新狀態取代舊狀態，不做差異合併。`stateVersion` 只用來丟棄晚到的舊訊息：同一台伺服器上，大廳與各局共用同一串號碼，只增不減（換局、回大廳都不歸零；同一版本可能重送，例如連線燈號改變）。客戶端只丟棄「小於」目前版本的訊息，並在每次 Socket 連線（含重連）時重新起算，因為伺服器重啟後號碼可能變小。
- 心跳與離線判定使用 Socket.IO 內建機制（`pingInterval` 5 秒、`pingTimeout` 10 秒）。

### 4.2 客戶端 → 伺服器

```ts
// 連線握手：io(url, { auth: { sessionToken } })；大螢幕：{ auth: { screenKey } }
export interface ClientToServerEvents {
  C2S_JOIN_ROOM: (msg: { clientMsgId: string; payload: { roomPin: string; nickname: string; seatPin: string; profileId?: string } }, ack: (r: CommandResult) => void) => void;
  C2S_RECLAIM_SEAT: (msg: { clientMsgId: string; payload: { seatIndex: number; seatPin: string } }, ack: (r: CommandResult) => void) => void; // token 遺失時找回座位
  C2S_HOST_UPDATE_LOBBY: (msg: { clientMsgId: string; payload: { houseRules?: HouseRulesConfig; seatOrder?: string[] } }, ack: (r: CommandResult) => void) => void;
  C2S_HOST_START_GAME: (msg: { clientMsgId: string; payload: {} }, ack: (r: CommandResult) => void) => void;
  C2S_HOST_RETURN_LOBBY: (msg: { clientMsgId: string; payload: {} }, ack: (r: CommandResult) => void) => void; // 只在 GAME_OVER 有效（§6.1）
  C2S_HOST_RESUME_SAVE: (msg: { clientMsgId: string; payload: { saveId: string } }, ack: (r: CommandResult) => void) => void;
  C2S_HOST_SEAT_TAKEOVER: (msg: { clientMsgId: string; payload: { seatIndex: number; cancel?: boolean } }, ack: (r: CommandResult) => void) => void;
  C2S_CLAIM_SEAT_TAKEOVER: (msg: { clientMsgId: string; payload: { takeoverCode: string; seatPin: string } }, ack: (r: CommandResult) => void) => void;
  C2S_ACTION: (msg: { clientMsgId: string; payload: PlayerAction }, ack: (r: CommandResult) => void) => void; // 見 §5.2
  C2S_DECISION_RESPONSE: (msg: { clientMsgId: string; payload: { decisionId: string; choice: DecisionChoice } }, ack: (r: CommandResult) => void) => void;
  C2S_DUEL_REPORT: (msg: { clientMsgId: string; payload: { duelId: string; winner: 'ATTACKER' | 'DEFENDER' } }, ack: (r: CommandResult) => void) => void;
  C2S_HOST_DUEL_VERDICT: (msg: { clientMsgId: string; payload: { duelId: string; winner: 'ATTACKER' | 'DEFENDER' | 'REMATCH' } }, ack: (r: CommandResult) => void) => void;
  C2S_SCRIPT_ACK: (msg: { clientMsgId: string; payload: { scriptId: string } }, ack: (r: CommandResult) => void) => void;
  C2S_SET_REACTION_PREFS: (msg: { clientMsgId: string; payload: { prefs: Record<string, 'AUTO_USE' | 'NEVER' | 'ASK'> } }, ack: (r: CommandResult) => void) => void; // key：道具 templateId
  // 存檔與跨局資料管理（§13.7），只在大廳可用
  C2S_HOST_LIST_SAVES: (msg: { clientMsgId: string; payload: {} }, ack: (r: CommandResult) => void) => void; // 結果以 S2C_SAVE_LIST 回傳
  C2S_HOST_DELETE_SAVE: (msg: { clientMsgId: string; payload: { saveIds: string[] } }, ack: (r: CommandResult) => void) => void;
  C2S_HOST_SET_RETENTION: (msg: { clientMsgId: string; payload: { days: 30 | 90 | 180 | null } }, ack: (r: CommandResult) => void) => void; // null＝永久保留
  C2S_GET_MY_RECORDS: (msg: { clientMsgId: string; payload: {} }, ack: (r: CommandResult) => void) => void; // 結果以 S2C_MY_RECORDS 回傳
  C2S_DELETE_MY_RECORDS: (msg: { clientMsgId: string; payload: {} }, ack: (r: CommandResult) => void) => void; // 刪除自己的玩家資料與戰績
  C2S_CREATE_PROFILE_TRANSFER: (msg: { clientMsgId: string; payload: {} }, ack: (r: CommandResult) => void) => void; // 舊手機產生轉移碼，以 S2C_PROFILE_TRANSFER_CODE 回傳
  C2S_LIST_PROFILES: (msg: { clientMsgId: string; payload: {} }, ack: (r: CommandResult) => void) => void; // 只回暱稱與最後出現日期，以 S2C_PROFILE_LIST 回傳
  C2S_LINK_PROFILE: (msg: { clientMsgId: string; payload: { transferCode: string } | { profileId: string; profilePin: string } }, ack: (r: CommandResult) => void) => void; // 新手機接上原本的戰績
  C2S_HOST_RESET_PROFILE_PIN: (msg: { clientMsgId: string; payload: { profileId: string; newPin: string } }, ack: (r: CommandResult) => void) => void;
  // 遊戲控制與維運（§13.8、§13.9、§15.4）
  C2S_HOST_PAUSE: (msg: { clientMsgId: string; payload: { paused: boolean } }, ack: (r: CommandResult) => void) => void;
  C2S_HOST_END_GAME: (msg: { clientMsgId: string; payload: { confirm: 'END' } | { cancel: true } }, ack: (r: CommandResult) => void) => void;
  C2S_BUG_REPORT: (msg: { clientMsgId: string; payload: { description: string; screenshotPng?: string } }, ack: (r: CommandResult) => void) => void; // screenshotPng：base64，上限 2 MB
  // 音量（§11.5）與中途加入（§13.11）
  C2S_HOST_SET_AUDIO: (msg: { clientMsgId: string; payload: Partial<AudioSettings> }, ack: (r: CommandResult) => void) => void;
  C2S_REQUEST_MIDGAME_JOIN: (msg: { clientMsgId: string; payload: { roomPin: string; nickname: string; seatPin: string; profileId?: string } }, ack: (r: CommandResult) => void) => void;
  C2S_HOST_ANSWER_JOIN: (msg: { clientMsgId: string; payload: { requestId: string; approve: boolean; insertAfterPlayerId?: string } }, ack: (r: CommandResult) => void) => void;
  C2S_HOST_CLEAR_ALL_RECORDS: (msg: { clientMsgId: string; payload: { confirm: 'CLEAR' } }, ack: (r: CommandResult) => void) => void;
}
```

### 4.3 伺服器 → 客戶端

```ts
export interface ServerToClientEvents {
  S2C_VIEW: (msg: { stateVersion: number; publicView: PublicView; privateView?: PrivateView }) => void; // 完整投影狀態（§4.1）
  S2C_WELCOME: (payload: { playerId: string; seatIndex: number; sessionToken: string; isHost: boolean }) => void;
  S2C_DECISION_REQUEST: (payload: DecisionRequest) => void; // 見 §4.4
  S2C_DECISION_CLOSED: (payload: { decisionId: string; reason: 'ANSWERED' | 'TIMEOUT' | 'CANCELLED' }) => void;
  S2C_EXECUTE_SCRIPT: (payload: { scriptId: string; actions: VisualAction[] }) => void; // 只送大螢幕
  S2C_PRIVATE_EVENT: (payload: PrivateEvent) => void; // 例：你抽到的道具、偷看到的牌面
  S2C_DUEL_STATE: (payload: DuelPublicState) => void;
  S2C_TAKEOVER_CODE: (payload: { seatIndex: number; takeoverCode: string; expiresAt: number }) => void; // 只送房主
  S2C_SEAT_REVOKED: (payload: { reason: 'TAKEOVER' }) => void; // 只送被接管的舊裝置
  S2C_GAME_OVER: (payload: { victoryType: VictoryType; winnerIds: string[]; scoreboard: FinalScoreEntry[]; stats: GameStatsSummary }) => void; // stats 見 §13.12
  S2C_SAVE_LIST: (payload: { saves: SaveSummary[]; retentionDays: 30 | 90 | 180 | null }) => void; // 只送房主
  S2C_SCREEN_SNAPSHOT_REQUEST: (payload: { reportId: string }) => void; // 只送大螢幕：請它回傳目前畫面截圖
  S2C_AUDIO_SETTINGS: (payload: AudioSettings) => void; // 送大螢幕與房主手機
  S2C_JOIN_REQUEST: (payload: { requestId: string; nickname: string; expiresAt: number }) => void; // 只送房主
  S2C_JOIN_PENDING: (payload: { requestId: string; status: 'WAITING_HOST' | 'WAITING_TURN_END' | 'REJECTED' | 'EXPIRED' }) => void; // 只送申請者
  S2C_MY_RECORDS: (payload: PlayerRecordSummary) => void; // 只送本人
  S2C_PROFILE_TRANSFER_CODE: (payload: { code: string; expiresAt: number }) => void; // 只送舊手機本人
  S2C_PROFILE_LIST: (payload: { profiles: { profileId: string; nickname: string; lastSeenAt: number }[] }) => void;
  S2C_PROFILE_LINKED: (payload: { profileId: string; nickname: string; mergedGames: number }) => void; // 新手機改存此 profileId
}
```

```ts
export interface AudioSettings { master: number; music: number; sfx: number; muted: boolean } // 0～100
```

指令失敗一律透過 acknowledgement 的 `CommandResult` 回傳，不另發錯誤事件。

### 4.4 決策請求

```ts
export interface DecisionRequest {
  decisionId: string;
  responderPlayerId: string;   // 由誰決定（斷片時為下家）
  subjectPlayerId: string;     // 為誰決定
  kind:
    | 'TAROT_ORIENTATION'      // 是否轉 180 度
    | 'CHOOSE_CARDS'           // 看 M 張選 N 張
    | 'CHOOSE_TARGET_PLAYER'
    | 'CHOOSE_TARGET_TILE'
    | 'CHOOSE_OPTION'          // 二選一或多選一
    | 'BUY_TAVERN'
    | 'BLACK_MARKET_BUY'
    | 'PAY_TO_PASS'            // 經過神殿／工會／黑市是否付費
    | 'CASINO_BET'
    | 'DICE_ITEM_WINDOW'       // 擲骰前／後是否使用骰子道具
    | 'REACTION_ITEM_WINDOW'   // 是否使用反應道具
    | 'DISCARD_TO_LIMIT';
  prompt: string;              // 已轉成玩家看得懂的中文說明
  options: DecisionOption[];   // 伺服器已過濾好的合法選項
  excluded?: { id: string; reason: string }[]; // 不可選的目標與原因（例：隱者保護）
  defaultOptionId: string;     // 逾時代行時採用（§13.4）
  timeoutMs: number | null;
}
```

**數位版規定**：手機不自行判斷合法目標。伺服器在 `options` 中只放合法選項，並在 `excluded` 中附上被排除的目標與原因，手機負責顯示。

### 4.5 公開與私有投影

```ts
toPublicView(state: GameState): PublicView;                     // 大螢幕與所有手機共用
toPrivateView(state: GameState, playerId: string): PrivateView; // 只送該玩家
```

| 資料 | 公開 | 本人私有 | 永不下發 |
| --- | --- | --- | --- |
| 生命、醉意、晶石、魂火、位置 | ✓ | | |
| 道具張數、大牌張數 | ✓ | | |
| 道具內容 | | ✓ | |
| 盲蓋大牌（未公開） | 只顯示張數 | 只顯示張數（本人也不知道牌面與正逆位） | |
| 已公開的大牌（審判保留、女祭司逆位） | ✓ | ✓ | |
| 偷看到的牌面（女祭司正位、神罰） | | 只給偷看者，且只在當下 | |
| 牌庫順序、PRNG 種子與狀態、他人 sessionToken、座位 PIN | | | ✓ |

**測試要求**：每個發往客戶端的訊息都經過「外洩檢查器」，確認不含任何 `sessionToken`、`seatPin`、`prng*` 欄位，以及非本人的道具內容。

### 4.6 斷線與重連

1. Socket.IO 自動重連；握手帶 `sessionToken`，伺服器立即送一次 `S2C_VIEW`（完整公開＋私有狀態、目前待決事項）。
2. `localStorage` 遺失 token 時，玩家可在加入頁選「找回座位」，輸入座位號與座位 PIN（`C2S_RECLAIM_SEAT`）。
3. Socket.IO 心跳逾時即視為離線，大螢幕 HUD 顯示離線標記。
4. 大螢幕重連同樣收到 `S2C_VIEW`，並放棄正在播放的演出，直接跳到最新畫面。

## 8. 核心資料結構

以下型別位於 `packages/game-rules/src/state/`。所有欄位都必須可 JSON 序列化（不得含 Map、Set、函數、class 實例）。

### 8.1 基礎列舉

```ts
export type RoleId = 'TEMPLAR' | 'RANGER' | 'MERCHANT' | 'GAMBLER' | 'PRIEST' | 'BARD';
export type ConstellationId =
  | 'ARIES' | 'TAURUS' | 'GEMINI' | 'CANCER' | 'LEO' | 'VIRGO'
  | 'LIBRA' | 'SCORPIO' | 'SAGITTARIUS' | 'CAPRICORN' | 'AQUARIUS' | 'PISCES';
export type Orientation = 'UPRIGHT' | 'REVERSED';
export type ItemCategory = 'DICE' | 'GENERAL' | 'GHOST';
export type ItemRarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY';
export type ItemTiming = 'PRE_ROLL' | 'POST_ROLL' | 'REACTION' | 'OWN_TURN' | 'PRE_DUEL' | 'AUTO';
export type RelicId = 'POPE_TWIN_KEYS' | 'MORNINGSTAR_CHALICE' | 'STARSHARD_CROWN';
export type StreetDistrict = 'CUPS_ST' | 'WANDS_ST' | 'PENTACLES_ST' | 'SWORDS_ST';
export type TileType =
  | 'START' | 'TAVERN' | 'MONASTERY' | 'TRIAL' | 'GUILD' | 'FORTUNE'
  | 'GRAVEYARD' | 'TEMPLE' | 'BLACK_MARKET' | 'DRUNK_ALLEY' | 'CASINO';
export type DieType = 'D4' | 'D8' | 'D12';   // 一般 D8；侏儒骰 D4；巨人骰 D12
export type MinigameId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type VictoryType = 'RELIC_ESCORT' | 'ELIMINATION' | 'HIGHEST_SCORE' | 'EARLY_END' | 'NO_WINNER';  // EARLY_END、NO_WINNER：§13.9
```

### 8.2 卡牌位置（zone）

每張實體牌（塔羅、道具、聖物）在任何時刻都恰好位於一個區：

```ts
export type CardZone =
  | { zone: 'MINOR_DECK' } | { zone: 'MINOR_DISCARD' }
  | { zone: 'MAJOR_DECK' } | { zone: 'MAJOR_DISCARD' }
  | { zone: 'ITEM_DECK' }  | { zone: 'ITEM_DISCARD' }
  | { zone: 'BLACK_MARKET' }
  | { zone: 'HAND_ITEM'; playerId: string }
  | { zone: 'HAND_MAJOR'; playerId: string }        // 盲蓋大牌，上限 2
  | { zone: 'RESOLVING'; ownerId: string }          // 正在結算中的牌（含鷹眼看 3 選 1、魔術師 5 選 2 的待選牌）
  | { zone: 'RELIC_HELD'; playerId: string }
  | { zone: 'RELIC_DROPPED'; tileId: number; switchesElapsed: number }
  | { zone: 'REMOVED' };                            // 移出遊戲（例：被世界犧牲；依卡面）
```

牌庫與棄牌堆的**順序**另以 ID 陣列保存（`decks.minor: string[]` 等），陣列內容必須與 zone 一致（由不變量檢查）。道具牌庫中的聖物以 ID 混在 `decks.item` 中。

### 8.3 玩家狀態

```ts
export interface PlayerState {
  id: string;
  nickname: string;
  seatIndex: number;              // 0～5，順時針
  roleId: RoleId;
  isHost: boolean;

  tileId: number;
  isGhost: boolean;
  hp: number; maxHp: 7 | 8;
  drunkenness: number;            // 0～5
  crystals: number;
  soulFire: number;               // 0～12
  ghostActionCount: number;

  skillUsedThisLap: boolean;
  bardSongUsesThisLap: number;    // 每圈最多 2

  statuses: StatusInstance[];     // 可疊加的持續狀態
}

export interface StatusInstance {
  statusId: string;               // 例：'PAUSED_NEXT_TURN'、'MONASTERY_PROTECTED'、'CURSED_BY_PRIEST'
  sourcePlayerId?: string;        // 例：神罰的祭司、謠言的吟遊詩人、結盟對象
  expires:
    | { kind: 'SUBJECT_NEXT_TURN_START' }
    | { kind: 'SOURCE_NEXT_TURN_START' }
    | { kind: 'NEXT_CONSTELLATION' }
    | { kind: 'END_OF_ROUND' }
    | { kind: 'ON_TRIGGER' };     // 觸發一次後移除（例：神罰在下次抽塔羅時）
}
```

連線狀態、`sessionToken`、座位 PIN **不在** `PlayerState` 中，由伺服器的 `session` 模組另外保存，以免被投影到客戶端。

### 8.4 卡牌實例

```ts
export interface TarotInstance {
  instanceId: string;
  templateId: string;             // 例：'MAJOR_02_HIGH_PRIESTESS'、'CUPS_01'
  orientation: Orientation;       // 洗牌時決定
  isPublic: boolean;              // 審判保留、女祭司逆位公開後為 true
}

export interface ItemInstance {
  instanceId: string;
  templateId: string;             // 對應印刷清單編號，例：'ITEM_33_SUBSTITUTE_DOLL'
}

export interface RelicState {
  relicId: RelicId;
  escortMode: 'DIRECT' | 'CHECKPOINT' | null;  // 被持有時才有值
  passedTempleCheckpoint: boolean;
}
```

卡牌的名稱、等級、售價、時機等靜態資料只存在卡表（`packages/catalog`），實例只存 `templateId`，避免狀態與卡表不一致。

### 8.5 遊戲根狀態

```ts
export interface GameState {
  schemaVersion: 3;               // v2.7 起為 3（新增 stats，§13.12）
  phase: 'LOBBY' | 'SETUP' | 'IN_TURN' | 'RESUME_LOBBY' | 'GAME_OVER';
  turnStep: TurnStep;             // §6.2 的狀態名稱
  rng: { algo: 'sfc32'; s: [number, number, number, number] };

  playerCount: 3 | 4 | 5 | 6;        // 中途加入時會增加（§13.11）
  turnOrder: string[];
  startingPlayerId: string;
  turnOwnerId: string;
  isFinalRound: boolean;
  eliminationCandidateId: string | null;   // 淘汰勝利候選人（§6.6）

  moon: { position: number; max: 9 | 10 | 12 };
  constellations: { deck: ConstellationId[]; revealed: ConstellationId[]; active: ConstellationId };

  players: Record<string, PlayerState>;
  taverns: Record<number, { ownerId: string | null; willProtected: boolean }>;
  traps: number[];                // 有捕獸夾的格號，不重複

  tarot: Record<string, TarotInstance>;
  items: Record<string, ItemInstance>;
  relics: Record<RelicId, RelicState>;
  zones: Record<string, CardZone>;          // instanceId / relicId → 所在區
  decks: { minor: string[]; minorDiscard: string[]; major: string[]; majorDiscard: string[];
           item: string[]; itemDiscard: string[]; blackMarket: string[] };

  move: { chainCount: number; passedTiles: number[]; passedPlayers: string[]; deferred: EffectPrimitive[] } | null;
  dice: DiceWindowState | null;
  duel: DuelState | null;
  pending: PendingDecision | null;
  effectStack: EffectFrame[];
  stats: GameStats;               // 本局紀錄（§13.12）

  houseRules: HouseRulesConfig;
}
```
