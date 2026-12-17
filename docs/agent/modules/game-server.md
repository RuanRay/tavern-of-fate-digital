# 模組：game-server（權威伺服器）

**路徑**：`apps/game-server`｜**依賴**：game-rules、protocol、catalog｜**技術**：Node.js 22 + Socket.IO 4

## 職責
- 連線、房間 PIN、`sessionToken`、`screenKey`、權限表。
- 動作管線：Zod 校驗 → 權限 → `clientMsgId` 去重 → 引擎 → 投影 → 外洩檢查 → 對每個連線送 `S2C_VIEW`；以 `CommandResult` 回條。
- 演出腳本產生與 `C2S_SCRIPT_ACK` 等待、決策倒數計時（計時器在伺服器，到期時送系統動作進引擎）。
- 存檔、還原、換機接管、房主暫代、撤銷。
- 提供手機與大螢幕的靜態頁面；大廳連線自我檢查。
- `storage` 模組：資料目錄、單局存檔檔案、存檔保留與清理、SQLite 跨局資料與遷移（§13.7）。

## 不負責
- 規則判定（一律交給 game-rules）。伺服器不得自己算合法目標或改狀態。

## 驗收
- `04_驗證與測試規範.md` §7 協定測試全過。
- 亂資料（fast-check）不讓伺服器崩潰。
- 斷線重連 3 秒內收到最新 `S2C_VIEW`。

---

# 規格書摘錄（v2.8，自動產生，勿手改）

> 以下由 `split.py` 從規格書 v2.8 原文擷取，章節編號保留原編號。規格書更新時重新產生。

## 2. 系統拓撲與連線

### 2.1 三端分工

| 終端 | 執行環境 | 職責 | 不負責 |
| --- | --- | --- | --- |
| **主機伺服器（Host Server）** | Node.js + TypeScript + Socket.IO；正式版在 Electron 主程序中執行，MVP 以 `node` 直接執行 | 權威遊戲狀態、規則引擎、亂數、存檔、連線與權限 | 任何畫面 |
| **大螢幕（Screen）** | Electron 視窗（MVP：瀏覽器全螢幕），執行 Phaser 4 | 顯示全場公開資訊、播放伺服器下發的演出腳本 | 規則判定、玩家輸入（電視可能沒有滑鼠） |
| **玩家手機（Mobile）** | iOS Safari／Android Chrome，Vue 3 網頁 | 個人隱私手牌、決策輸入、對決結果回報 | 規則判定、亂數、合法目標計算 |

大螢幕上公開數值常駐顯示：活人的生命（0～8）、醉意（0～5）、晶石；亡魂的魂火（0～12）、晶石；以及酒館、聖物、手牌張數。

**數位版規定**：所有「房主操作」（開局、換機接管、社交裁決、恢復存檔）都必須能在**房主手機**完成；大螢幕上的按鈕只是方便有滑鼠時使用，不能是唯一入口。房主＝第一位加入的玩家，可在大廳轉讓。

### 2.2 連線方式

1. **區域網路直連（預設）**：伺服器啟動時偵測區網 IP，大螢幕顯示 `http://<區網IP>:<埠>/?room=<房間碼>` 的 QR Code 與文字網址。
2. **房間 PIN**：每局產生 4 位數 PIN 顯示在大螢幕；手機加入時需輸入。用來防止同一個 Wi-Fi 上的其他人誤闖。
3. **Cloudflare Tunnel（選用備援）**：只在路由器開了 AP 隔離、手機連不到電腦時使用。介面需提醒：需要外網、延遲較高、網址是公開的（因此 PIN 為必填）。
4. mDNS（`tavern-of-fate.local`）只作為加分項，不可作為唯一入口；許多 Android 瀏覽器無法解析 `.local`。

### 2.3 瀏覽器能力限制（數位版規定）

- 區網 HTTP 不是安全環境（secure context），Screen Wake Lock 等功能不可用（[MDN：Screen Wake Lock API](https://developer.mozilla.org/docs/Web/API/Screen_Wake_Lock_API)）。
- iOS Safari 不支援 `navigator.vibrate()`。
- 手機鎖屏或切到其他 App 時，瀏覽器會暫停分頁並中斷 WebSocket。

因此：**設計上假設手機隨時會斷線**。斷線重連必須快速、無損（§4.6、§12.5）；Wake Lock 只在 HTTPS 下作為加分功能嘗試，失敗不影響遊戲。提示音、閃光作為震動的替代。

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

### 10.4 結果回報與裁決

```
DUEL_ANNOUNCE ──▶ PRE_DUEL_ITEMS（雙方依序決定是否使用戰前道具）
   ──▶ MINIGAME_PICK（擲 D8 或指定者選擇）
   ──▶ MINIGAME_PLAY（線下進行；骰子對決與騙子骰由伺服器擲骰）
   ──▶ REPORT（雙方手機各自回報：我贏／對方贏／平手）
   ──▶ RESOLVE（§10.1 結果，可能接著進入死亡結算）
```

- 雙方回報一致 → 立即結算。
- 雙方回報不一致，或 60 秒內只有一方回報 → 由裁決者決定：一般為房主；**房主是對決當事人時，改由座位順序中房主之後第一位「非當事人、在線」的玩家裁決**（已確認，2026-12-14）。若沒有符合條件的在線玩家，等待 30 秒後由伺服器擲 D8 決定（單數攻方勝、雙數守方勝）。裁決結果在大螢幕公開顯示。
- **斷線不判負**：當事人斷線時對決暫停，大螢幕顯示「等待重連」；裁決者可選擇等待或直接裁決。
- 對決進行中不套用決策超時，避免線下遊戲還沒玩完就被判定。

### 12.6 遊戲事件紀錄

派對中常有人在倒酒或聊天時錯過剛發生的事，手機提供「紀錄」分頁。

- **來源**：伺服器把引擎事件（§5.1 `events`）轉成一句話的紀錄，例如「阿明對小華使用了『盜運骰』，小華的骰子從 7 變成 2」。文字由 `ui-tokens/strings` 的模板產生，卡名使用卡表原文。
- **隱私**：每筆紀錄分成公開與私有。公開紀錄所有人可見；私有紀錄（例如「你抽到了『解酒草』」）只出現在本人手機。產生後同樣經過外洩檢查（INV-09）。
- **演出同步**：會在大螢幕揭曉的事件，紀錄與 `S2C_VIEW` 一樣等演出播放到該步才出現（§11.4）。
- **內容**：`publicView.log` 帶最近 50 筆公開紀錄，`privateView.log` 帶本人最近 50 筆私有紀錄；兩者以伺服器序號合併顯示，最新在上。點一筆可展開卡面原文。
- **大螢幕**：左下角顯示最近 3 筆公開紀錄，8 秒後淡出。
- **完整紀錄**：所有紀錄跟著存檔保存；結算畫面與手機可看整局紀錄。

## 13. 存檔、換機與超時

### 13.1 存檔與完整還原

- 伺服器每處理一個動作就把它追加到 `<資料目錄>/saves/<gameId>/actions.jsonl`（資料目錄見 §13.7）；每個玩家回合結束時另存一份完整快照 `snapshot.json`（先寫 `.tmp` 再改名，避免寫到一半）。
- 還原＝讀最新快照＋重播其後的動作紀錄，**可精確回到中斷當下**，包含進行中的決策請求與對決。
- 還原後進入 `RESUME_LOBBY`：所有玩家標為離線，大螢幕顯示各座位連線燈號；玩家用原手機自動歸位，或由房主發起換機接管。全員歸位後房主按「繼續」，待決事項的倒數計時從頭開始。

### 13.2 換機接管

適用：玩家手機沒電、當機、換裝置。

1. 房主在**自己的手機**選擇座位，發送 `C2S_HOST_SEAT_TAKEOVER`。
2. 伺服器作廢該座位舊 token，若舊裝置仍連線則送 `S2C_SEAT_REVOKED`；產生 5 分鐘有效的一次性接管碼，**只送到房主手機**（`S2C_TAKEOVER_CODE`），以 QR Code 和 6 位數字顯示。
3. 新裝置掃碼（或輸入數字）後，還要輸入該座位的**座位 PIN**，送 `C2S_CLAIM_SEAT_TAKEOVER`。
4. 驗證通過後回 `S2C_WELCOME`＋`S2C_VIEW`，新裝置繼承手牌與待決事項；大螢幕公告「座位 X 已換機」，讓全桌知情。
5. 逾時或房主取消時，接管碼作廢，座位維持離線。

玩家忘記座位 PIN 時，房主可在接管流程中選擇「重設 PIN」，此動作會在大螢幕公開顯示。

### 13.3 房主斷線

房主離線**不會**自動轉移（房主手機常因鎖屏短暫斷線）。只有在「需要房主操作」的時候房主不在線，例如換機接管、對決裁決、恢復存檔：

1. 先等房主 30 秒。
2. 仍未上線時，交給座位順序中房主之後第一位在線玩家代理，大螢幕公告「由 X 暫代房主」。暫代期間所有房主操作與房主面板都由暫代者處理（已確認，2026-12-17）。
3. 房主重新上線後立即恢復身分。房主也可隨時手動轉讓。

### 13.4 決策逾時代行

房規 `decisionTimeoutSec` 可選 20／30／45 秒（預設 30；**不提供「不限時」**）。逾時時依 `DecisionRequest.defaultOptionId` 代行：

| 決策 | 預設 |
| --- | --- |
| 塔羅是否轉向 | 不轉 |
| 看 M 張選 N 張 | 依原順序取前 N 張 |
| 購買酒館、黑市購買、付費經過 | 不買、不付 |
| 二選一（例：醉倒巷付 3 晶石或暫停） | 不消耗晶石的選項 |
| 指定目標 | 合法目標中順時針最近的一位 |
| 選小遊戲 | 擲 D8 |
| 賭場開局 | 不開局；跟注者不跟 |
| 擲骰道具、反應道具視窗 | 不使用 |
| 棄牌至上限 | 棄掉最近取得的牌 |

玩家**離線**時倒數照常進行（大螢幕顯示「等待重連中」），對決例外（§10.4）。

### 13.5 中途離開：全自動代行

**已定案（2026-12-15）**：玩家永久離開時，座位改為由伺服器全自動代行，直到遊戲結束或有人透過換機接管接手。

- **啟動**：房主在手機上把座位標為「離開」，大螢幕公告。暫時斷線不會自動進入代行。
- **代行策略**（`packages/game-rules/src/bot/`，與模擬器共用）：
  - 每次需要決策時立即依簡單規則決定，不等待超時。
  - 購買：晶石扣掉保留 5 後仍買得起才買酒館；聖物只要買得起就買。
  - 擲骰與反應道具：只在明顯有利時使用（例如解酒草在喝酒時、木盾在對決落敗時）。
  - 指定目標：優先選綜合分數最高的對手。
  - 大牌：移動前一律打出；轉向決策照預設不轉。
- **實體行為**：代行座位不喝酒，大螢幕的喝酒提示對該座位改顯示「（代行）」。
- **對決**：代行座位無法參加線下小遊戲，改由伺服器替雙方各擲 D8 比大小決定（不可用骰子類道具）。
- **計分**：代行座位照常計分，可以獲勝，大螢幕標示「代行」。
- **回歸**：原玩家或其他人可透過換機接管（§13.2）接手，代行立即停止。

### 13.6 撤銷上一步

派對遊戲常有誤按或回報錯誤。房主可在手機上撤銷最近一個玩家動作：

- 可撤銷：最近一個由玩家送出的動作（行動、決策回應、對決回報），以及它引發的所有自動結算。
- 做法：從動作紀錄移除該動作，從前一個快照重播（§5.2）。因為亂數是確定性的，**重做同樣的選擇會得到同樣的骰子與牌**，所以撤銷不能拿來重擲運氣。
- 限制：只能撤銷 1 步；遊戲結束後不能撤銷；撤銷需要動作者本人在手機上同意（動作者離線時由房主決定）。
- 動作者 30 秒內未回覆視為拒絕，狀態不變；期間有新動作時請求也作廢（已確認，2026-12-17）。
- 撤銷會在大螢幕公開顯示「房主撤銷了：……」。
- 已經在手機上私下看到的資訊（例如偷看到的牌面）無法收回；這是撤銷的已知限制，在介面上提示。

### 13.7 資料儲存

**已定案（2026-12-15）**：不架資料庫伺服器。單局進度用檔案（§13.1），跨局資料用本機 SQLite 單一檔案。所有資料只存在主機電腦，不上傳任何地方。

#### 資料目錄

| 執行方式 | 資料目錄 |
| --- | --- |
| MVP（`pnpm dev`） | 專案根目錄下的 `data/`（已列入 `.gitignore`） |
| 正式版（Electron） | Electron `app.getPath('userData')` 下的 `data/`（Windows：`%APPDATA%/<應用名稱>/data`；macOS：`~/Library/Application Support/<應用名稱>/data`），**不放在安裝目錄**，更新或重裝不會遺失 |

```
data/
├── saves/<gameId>/      # 單局存檔：actions.jsonl、snapshot.json、meta.json
├── reports/             # 問題回報（§15.4）
├── tavern.db            # 跨局資料（SQLite）
└── settings.json        # 主機設定：存檔保留天數、上次選用的網卡與埠
```

`meta.json` 記錄：建立時間、最後更新時間、狀態（`IN_PROGRESS`／`FINISHED`）、玩家暱稱與角色、目前回合數，供存檔清單顯示而不必讀整個快照。

#### 跨局資料

| 資料表 | 內容 | 用途 |
| --- | --- | --- |
| `player_profiles` | `profileId`、暱稱、最近選用角色、建立與最後出現時間 | 再次加入時自動帶入暱稱；累計戰績 |
| `game_results` | `gameId`、開始與結束時間、人數、勝利類型、時長、房規摘要 | 戰績與統計 |
| `game_result_players` | `gameId`、`profileId`、座位、角色、是否獲勝、最終分數、生命、晶石、酒館數、死亡次數、斷片次數、喝酒杯數、對決勝場、對決敗場、是否曾全自動代行 | 個人戰績 |
| `house_rule_presets` | 名稱、`HouseRulesConfig` JSON、最後使用時間 | 大廳一鍵套用上次房規 |

- **玩家身分**：沒有帳號。手機第一次加入時產生隨機 `profileId`，存在手機 `localStorage`（與 `sessionToken` 分開，跨局保留），並請玩家自設 4 位數**戰績 PIN**（伺服器只存雜湊）。同一支手機再次加入時自動帶入暱稱與戰績。
- **換手機接上戰績（玩家自由選擇）**：新手機第一次加入時，詢問「要接上以前的戰績嗎？」，可選「接上」或「建立新的玩家資料」。之後也能隨時在「我的戰績」選擇接上。接上有兩種方式：
  1. **舊手機在身邊**：舊手機在「我的戰績」按「轉移到新手機」，顯示 10 分鐘有效的 6 位數轉移碼，新手機輸入即可。
  2. **舊手機不在**：新手機從本機的玩家資料清單（只顯示暱稱與最後出現日期）選擇自己，輸入戰績 PIN。連續輸錯 5 次鎖定該資料 10 分鐘。
- **接上的結果**：新手機改用原本的 `profileId`，舊手機仍可繼續使用（一份資料可對應多支手機）。若新手機已有自己的戰績，兩份戰績合併到原本的玩家資料，並刪除新手機那份空殼；合併後無法拆回，介面會先提示。
- **限制**：同一局內兩個座位不能是同一份玩家資料；接上動作只能在大廳或遊戲結束後進行。
- **忘記戰績 PIN**：房主可在「存檔管理」為該玩家資料重設 PIN，大螢幕會公開顯示「X 的戰績 PIN 已被房主重設」。
- **寫入時機**：遊戲結束（`S2C_GAME_OVER`）時一次寫入 `game_results` 與 `game_result_players`；中途放棄的局不計入戰績。
- **畫面**：結算畫面顯示本局結果、本局紀錄（§13.12）與各玩家累計勝場；手機「我的戰績」顯示總場數、勝率、各角色勝場、累計喝了、對決勝率、最近 10 局。
- **技術**：優先使用 Node.js 內建 `node:sqlite`（不需原生模組，Electron 打包較單純）；若打包時 Electron 內建的 Node 版本不支援，改用 `better-sqlite3`。存取一律包在 `game-server` 的 `storage` 模組介面後面，規則引擎不接觸資料庫。
- **結構版本**：資料庫內有 `schema_version`，啟動時依序執行遷移腳本；遷移前先複製一份 `tavern.db.bak`。

#### 存檔保留與刪除

- **預設保留 3 個月**：最後更新時間超過 90 天的單局存檔，在伺服器啟動時自動刪除。房主可在設定中改為 30、90、180 天或永久保留（存在 `settings.json`）。
- **只清單局存檔，不清戰績**：自動清理只刪除 `saves/` 下的資料夾；`tavern.db` 的戰績不會因此消失。
- **手動刪除**：房主在手機大廳的「存檔管理」看到所有存檔（狀態、日期、玩家、回合數），可單筆或多筆刪除；刪除前需再按一次確認。進行中的那一局不能刪除。
- **戰績刪除**：每位玩家可在手機上刪除自己的玩家資料與戰績（`C2S_DELETE_MY_RECORDS`）；房主可清除全部戰績，需輸入「CLEAR」確認。
- **磁碟保護**：可用空間低於 200 MB 時，大廳顯示警告，並提示房主清理舊存檔；寫入失敗時遊戲照常進行，但大螢幕提示「目前無法存檔」。
- 撤銷（§13.6）與重播所需的動作紀錄保留到該存檔被刪除為止。

### 13.8 房主暫停遊戲

- 房主手機頂部有「暫停」按鈕；房主不在線時依 §13.3 由暫代者操作。
- 暫停時：所有決策倒數、對決等待計時、擲骰視窗計時全部凍結；大螢幕顯示「暫停中」覆蓋層與暫停時長；所有玩家指令回 `CommandResult { ok: false, code: 'PAUSED' }`（`C2S_BUG_REPORT`、戰績查詢、換機接管除外）。
- 繼續時：凍結的倒數從暫停當下的剩餘秒數接續，但至少補回 10 秒，讓回來的人有時間看清楚。
- 暫停不是遊戲動作，不寫入動作紀錄、不影響重播；暫停狀態與開始時間記在伺服器 session，存檔時一併寫入 `meta.json`，還原後一律處於暫停，由房主按繼續。
- 一般玩家可在手機按「請求暫停」，房主手機收到通知；是否暫停由房主決定。

### 13.9 提前結束遊戲

- 房主在手機選「提前結束」並輸入「END」確認後，大螢幕顯示 10 秒倒數「房主即將結束本局」，期間房主可取消。
- 倒數結束時，以 `SYSTEM` 身分寫入動作 `END_GAME_EARLY`：先結算完當下的效果堆疊與待決事項（待決事項依 §13.4 預設選項代行），再依 §6.6「分數勝利」的計分方式，以當下狀態計分（只算活人；同分醉意低者勝）。
- 勝利類型記為 `EARLY_END`，戰績照常寫入（§13.7），結算畫面標示「提前結束」。
- 全員都是亡魂時無法計分，結果為「無人獲勝」。

### 13.10 舊版存檔相容

程式更新後仍要能繼續更新前的存檔。

- `meta.json` 記錄 `appVersion`、`engineVersion`、`saveFormatVersion`；`GameState` 帶 `schemaVersion`（§8.5）。
- **狀態遷移**：`schemaVersion` 每次變更都要在 `packages/game-rules/src/migrations/` 新增 `vN→vN+1` 轉換函式與測試（以舊版存檔樣本為輸入）。讀檔時依序套用到最新版。
- **動作紀錄**：重播只保證在**同一個 `engineVersion`** 下結果相同。讀到不同版本的存檔時，只讀最新快照並遷移，不重播其後的動作紀錄；因此快照時間點之後的動作會遺失（最多一個玩家回合），還原畫面會先提示「此存檔來自舊版本，將從最近的回合開始繼續」。
- 遷移後的第一步不能撤銷（§13.6）。
- **無法遷移**（例如跨越太多版本或檔案損毀）：存檔清單標示「無法讀取」與原因，不自動刪除，仍可手動刪除或匯出。
- 每次發布新版前，CI 以 `test/fixtures/saves/` 中各舊版本的存檔樣本跑遷移測試；版本號每次改動 `schemaVersion` 都要新增一份樣本。

### 13.11 中途加入新玩家

**已定案方向（2026-12-15）**：開局後可加入新玩家，總人數上限 6。新玩家的開局資源採「追趕補償」（下方表格；設計者 2026-12-15 確認，數值試玩後再調）。

#### 流程

1. 新玩家掃大螢幕的 QR Code，輸入房間 PIN、暱稱、自設座位 PIN，送出 `C2S_REQUEST_MIDGAME_JOIN`；可選擇接上自己的戰績（§13.7）。
2. 房主手機收到申請（`S2C_JOIN_REQUEST`），選擇核准或拒絕，並選擇插入位置（預設：插在起始玩家之前，也就是每一輪最後行動）。申請 3 分鐘未處理即失效。
3. 核准後等到**目前玩家的回合結束（TURN_END）**才加入，不打斷進行中的結算、決策與對決；申請者手機顯示「等待本回合結束」。
4. 加入時以 `SYSTEM` 身分寫入動作 `PLAYER_JOIN`（含暱稱、插入位置），所以存檔、撤銷與重播都能重現；新玩家的角色、道具由 `state.rng` 決定。
5. 大螢幕播放加入演出並公告「X 加入了酒館」；新玩家依座位順序正常輪到。

#### 不能加入的時機

- 已滿 6 人。
- 已進入最後一輪（`isFinalRound`）或遊戲已結束。
- 遊戲暫停中可以申請，但要等繼續後的 TURN_END 才加入。

#### 開局資源（追趕補償）

| 項目 | 內容 |
| --- | --- |
| 角色 | `RANDOM`：從尚未使用的角色中隨機抽 1 張；`PICK`：新玩家從尚未使用的角色中自選（6 人上限，角色一定夠） |
| 位置 | 起點（第 0 格），不觸發經過或停留效果，不領起點收入 |
| 生命／醉意／魂火 | 生命為角色開局生命（全滿）；醉意 0；魂火 0 |
| 晶石 | 在場所有活人目前晶石的平均值（無條件捨去），至少 5；再加上角色晶石調整 |
| 道具 | 從道具牌庫頂抽 2 張；抽到聖物時，聖物放回牌庫原位置下方第 3 張，再補抽 |
| 酒館、大牌 | 無 |
| 技能 | 視為已重置 |

#### 對其他規則的影響

- **月相軌終點**依新人數重新決定（§6.2：3 人 9、4 人 12、5 人 10、6 人 12），從下一次 `MOON_ADVANCE` 起適用；若目前位置已達新終點，下一次推進時立即翻星座。
- **淘汰勝利候選人**（§6.6）：有新的活人加入，視同有人復活，清除候選紀錄。
- **分數勝利**與**戰績**：中途加入者照常計分、可以獲勝；戰績標記「中途加入」。
- **「下家」「上家」、順時針結算**一律依加入後的新座位順序。
- 玩家帶走手機離開的座位仍用全自動代行（§13.5）；新玩家也可以選擇改用換機接管（§13.2）接手代行中的座位，而不是新增座位。

### 13.12 本局紀錄（結算統計）

**已定案（2026-12-16）**：結算畫面右側顯示「本局紀錄」，手機結算頁顯示每位玩家自己的數字。統計只用公開資訊，不透露任何人的手牌、偷看結果或私下的選擇。

#### 統計項目

| 項目 | 計算方式 | 大螢幕顯示範例 |
| --- | --- | --- |
| 本局時間 | 開局到 `GAME_OVER` 的實際經過時間，**扣除暫停時間**（§13.8） | 2 小時 06 分 |
| 回合數 | 已翻開的星座張數，加上全桌行動次數（被暫停的行動也算 1 次） | 8 季・96 次行動 |
| 對決 | 已結算的對決場數，包括亡魂對決與榮耀之鬥；平手重比仍算同一場 | 11 場 |
| 全桌喝了 | 所有「喝 N」實際讓醉意增加的總和 | 47 杯 |
| 最會喝 | 個人「喝了」最多的玩家 | 大熊 12 杯 |
| 最常斷片 | 個人斷片次數最多的玩家 | 大熊 3 次 |

- **「喝」怎麼算**：以醉意實際增加的量計算。被道具或技能擋掉、轉給別人的不算在原本的人身上，而是算在實際喝的人身上。醉意已滿 5 時再被要求喝，照設計文件仍算「有喝」，同樣計入。
- **飲酒用語跟房規走**（§14 `penaltyTheme`）：`ALCOHOL_STANDARD` 顯示「喝了 N 杯」；`NON_ALCOHOL_PARTY` 顯示「受罰 N 次」；`PURE_BOARDGAME` 顯示「醉意累計 N」。
- **並列**：最高值有多人時全部列出，例如「大熊、阿睿 各 3 次」；最高值是 0 時顯示「沒有人斷片」。
- **對象**：中途加入的玩家從加入時起算（§13.11）；全自動代行的座位照常計算（§13.5）。
- **撤銷**（§13.6）：統計由 reducer 更新，撤銷時跟著還原，不會重複累計。

#### 狀態與訊息

```ts
export interface GameStats {
  startedAt: number;               // 開局時間（伺服器時間）
  pausedMs: number;                // 累計暫停毫秒數，由伺服器 session 在繼續時寫入
  actionCount: number;             // 全桌行動次數
  duelCount: number;               // 已結算的對決場數
  perPlayer: Record<string, {
    drinks: number;                // 醉意實際增加量的總和
    blackouts: number;             // 斷片次數
    deaths: number;                // 死亡次數
    duelsWon: number;
    duelsLost: number;
  }>;
  partial: boolean;                // 由舊存檔遷移而來、缺少前段資料時為 true
}
```

- `GameState.stats`（§8.5）由規則引擎在對應事件發生時更新：`TURN_START` 加行動次數、`DUEL_SETTLED` 加對決場數與勝敗、`DRINK_AFTER` 加醉意增加量、斷片結算（§6.5）加斷片次數、`DEATH` 加死亡次數（事件名稱見 §9.4）。
- `pausedMs` 不是遊戲動作（§13.8），不影響重播；存檔時跟著 `meta.json` 一起寫入。
- `S2C_GAME_OVER` 增加 `stats` 欄位，內容是上面六個項目算好的顯示值，以及每位玩家的個人數字。
- **舊存檔**：從 `schemaVersion` 2 遷移到 3 時，`stats` 以 0 起算並設 `partial: true`；結算畫面在本局紀錄下方註明「本局紀錄從讀檔後開始計算」。

#### 畫面

- **大螢幕結算畫面**：右側「本局紀錄」固定顯示上面六項，順序不變。分數勝利時，下方加一行「由分數最低的 X 朗讀結語」（設計文件的說書人腳本為選用演出，分數最低有多人時取座位號較小者）；聖物勝利與淘汰勝利改顯示「由 X 唸出許願台詞」。
- **手機結算頁**：在自己的名次下方顯示「你本局：喝了 N 杯・斷片 N 次・對決 N 勝 N 敗・死亡 N 次」。
- **戰績**（§13.7）：`game_result_players` 加入 `drinks`、`duels_won`、`duels_lost` 三欄；「我的戰績」增加「累計喝了」與「對決勝率」。

### 15.4 一鍵回報問題

實機試玩時，玩家發現問題當下就能回報，開發者事後可精確重現。

1. 任何玩家或房主在手機選單按「回報問題」，填一句描述（可空白），送出 `C2S_BUG_REPORT`；可附自己手機畫面的截圖。
2. 伺服器同時請大螢幕回傳當下畫面截圖（`S2C_SCREEN_SNAPSHOT_REQUEST`，Phaser 以 renderer snapshot 取得），最多等 3 秒。
3. 伺服器在 `<資料目錄>/reports/<時間>-<gameId>/` 寫入：描述與回報者、`appVersion`／`engineVersion`、本局初始種子、最新快照與完整動作紀錄、事件紀錄、伺服器最近 500 行日誌、各連線的裝置資訊（User-Agent、連線狀態）、兩張截圖。
4. 回報**不中斷遊戲**，也不寫入動作紀錄；大螢幕只顯示 2 秒小提示「已記錄問題回報」。
5. 回報資料夾只存在主機電腦，**種子不會傳給任何客戶端**（INV-09 照舊）；房主可在大廳「存檔管理」看到回報清單並匯出為 zip。
6. `tools/simulator --replay <報告資料夾>` 可直接重播到回報當下。
7. 回報資料夾與存檔適用同一保留天數（§13.7）。

### 16.3 執行與打包

**MVP（路線圖階段 1～3）**：不打包。`pnpm dev` 啟動 game-server（同時提供手機與大螢幕頁面），在電腦瀏覽器以全螢幕開啟 `http://localhost:<埠>/screen/?key=<screenKey>`。

**正式版（路線圖階段 4）**：

1. 編譯共用套件與兩個前端。
2. `apps/desktop`（Electron）在主程序中直接載入 game-server 模組（不需要 sidecar），並開啟全螢幕視窗載入 `http://localhost:<埠>/screen/`。
3. 以 electron-builder 產出 Windows `.exe` 安裝檔與 macOS `.dmg`。

大螢幕與手機網頁由同一個伺服器提供，同源，不會遇到自訂協定與混合內容限制。安裝檔約 100 MB 以上；Windows 需處理防毒誤報與防火牆允許區網連入，macOS 需簽章與公證。

### 16.5 大廳連線自我檢查

伺服器啟動時檢查並在大廳顯示結果：

- **網卡選擇**：列出所有網卡，排除 VPN、虛擬機、Docker 等虛擬介面；有多個可用 IP 時讓房主選擇，QR Code 隨之更新。
- **連接埠**：預設埠被佔用時自動改用下一個可用埠。
- **防火牆**：Windows 首次啟動時提示允許「私人網路」連入；大廳提供「手機連不上？」說明頁。
- **自我連線測試**：伺服器從自己的區網 IP 連回自己，失敗時提示可能是防火牆或 AP 隔離，並建議改用 Cloudflare Tunnel。
