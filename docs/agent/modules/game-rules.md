# 模組：game-rules（規則引擎）

**路徑**：`packages/game-rules`｜**依賴**：protocol、catalog｜**被依賴**：game-server、simulator

## 職責
- `applyAction(state, action) → { state, events }`：純函式、可序列化的 reducer。
- 回合狀態機、效果堆疊、DSL 直譯、事件鉤子、手寫處理器、亂數、不變量、投影與外洩檢查、決策逾時預設、全自動代行機器人。

## 禁止（本模組特別嚴格）
- 不得使用 `Math.random`、`Date.now`、`setTimeout`、Promise、async、任何 I/O 或 Node 專屬 API。
- 不得修改輸入的 `state`（測試中以 `Object.freeze` 深度凍結輸入檢查）。
- 不得在 `GameState` 放函式、類別實例、`Map`／`Set`、`undefined` 以外無法 JSON 化的值。
- `test/scenarios/**` 與 `src/invariants.ts` 受保護。

## 必讀
- `03_卡牌建檔規範.md`、`04_驗證與測試規範.md` §2～§6
- 下方規格書摘錄中與任務相關的章節（不必全讀）

## 驗收
- 單元＋卡牌＋情境測試全過；模擬器 1,000 局 0 死鎖 0 違反；重播確定性測試通過。

---

# 規格書摘錄（v2.8，自動產生，勿手改）

> 以下由 `split.py` 從規格書 v2.8 原文擷取，章節編號保留原編號。規格書更新時重新產生。

## 5. 規則引擎架構

### 5.1 核心模型：可序列化的 reducer

規則引擎（`packages/game-rules`）是不依賴網路與畫面的純 TypeScript 模組，核心介面如下：

```ts
export function applyAction(
  state: GameState,
  action: EngineAction,   // 玩家動作、決策回應、對決結果、系統事件（逾時）
): {
  state: GameState;              // 新狀態（不修改舊狀態）
  events: GameEvent[];           // 本次產生的事件，供演出與日誌使用
};
```

- **所有需要玩家回應的時刻，都以資料表示**：`state.pending` 存放目前的待決事項（決策請求、對決、擲骰視窗），以及「回應之後要接著執行的剩餘效果」（效果堆疊 `state.effectStack`）。引擎回傳後就停下，等下一個 `EngineAction`。
- **不使用協程、Promise 或 callback 掛起流程**。因此任何時刻的 `GameState` 都能直接 `JSON.stringify` 存檔，並完整還原。
- 引擎內所有亂數都從 `state.rng`（PRNG 狀態）取得，取用後狀態一起前進。同一份初始狀態＋同一串動作＝完全相同的結果。

### 5.2 動作紀錄與重播

```ts
export interface ActionLogEntry {
  index: number;
  at: number;                 // 伺服器時間戳（僅供紀錄，不影響規則）
  actorPlayerId: string | 'SYSTEM';
  action: EngineAction;
}
```

- 伺服器依序寫入 `actionLog`。存檔＝最近一次的完整狀態快照＋其後的動作紀錄（§13.1）。
- 重播工具讀入初始種子與動作紀錄即可重現整局，用於除錯與回報 Bug。

### 5.3 效果堆疊

卡牌、技能、格子、星座效果都被展開成效果指令（§9），推進 `effectStack` 依序執行：

1. 從堆疊頂端取出一個指令執行。
2. 指令若需要玩家決策，建立 `pending`，引擎回傳並等待；收到回應後從同一位置繼續。
3. 指令若觸發事件鉤子（§9.4），鉤子的效果依優先級插入堆疊。
4. 每一步檢查勝利條件（§6.6）；一旦成立立即結束遊戲。
5. 單一玩家回合內執行的指令數上限 500，超過即視為無限迴圈，於開發版拋錯、正式版記錄並強制結束該連鎖。

### 5.4 亂數

- 演算法：sfc32（128 位元狀態，與 §8.5 `rng` 欄位一致），每局種子由 `crypto.getRandomValues` 產生。
- 用途：洗牌、塔羅正逆位、擲骰、隨機選取、平手擲 D8、小遊戲編號。
- 塔羅正逆位在**洗牌時決定**（模擬設計文件的「攤開畫圓打散」），存在卡牌實例上；抽到時才公開給有權看的人。
- 牌庫抽完、把棄牌堆洗成新牌庫時，塔羅牌的正逆位**重新隨機決定**（等同重新用塔羅洗法）；道具牌只重洗順序。

## 6. 回合與狀態機

### 6.1 局的生命週期

```
LOBBY ──開局──▶ SETUP ──▶ IN_TURN（循環）──勝利成立──▶ GAME_OVER
  ▲                              │
  └──────恢復存檔（RESUME_LOBBY：等待全員歸位）◀─────┘
```

- **GAME_OVER 之後**：房主可以沿用原設定直接再開一局（`C2S_HOST_START_GAME`），或回到大廳（`C2S_HOST_RETURN_LOBBY`）。回大廳時保留座位、房規與已選角色，可以再換人、改設定。

- **SETUP**（依設計文件「開局準備」）：分配角色（房規 `roleMode`：`RANDOM` 隨機分配；`PICK` 沿用玩家在大廳選的角色，§14）；決定起始玩家與座位；計算開局晶石（座位晶石＋角色晶石調整）；洗塔羅兩疊並決定正逆位；道具牌庫洗勻後每人輪流抽 2 張；剩餘牌庫分上下兩半，3 張聖物洗入上半疊再放回下半疊上方；翻 5 張到黑市展示列（翻到聖物照樣佔名額）；12 張星座洗勻翻開第 1 張；月相標記放在起點；所有棋子放第 0 格。

### 6.2 單一玩家回合

```
TURN_START
  │ 被暫停？──是──▶ 清除暫停，不推進月相，不移動不觸發 ──▶ TURN_END
  │ 否
  ▼
MOON_ADVANCE          月相 +1（亡魂也推進）
  │
  ├─ 亡魂且魂火 ≥ 7 ──▶ REVIVE（§6.4）──▶ 以活人身分繼續
  ├─ 亡魂 ──▶ GHOST_TURN（§6.4）──▶ ACTION_END
  ▼
PRE_MOVE_ACTIONS      自由行動時段 A：可打出 1 張大牌（或留到移動後）、使用「自己的回合」道具、
                      發動角色技能；按「擲骰」結束此時段
  ▼
DICE_WINDOW           §6.3：擲骰前道具 → 擲骰 → 擲骰後道具
  ▼
MOVE                  逐格移動，記錄經過的格子與玩家（§7.3）；途中檢查聖物勝利
  ▼
PASS_RESOLVE          依經過順序結算「經過」效果，含需要決策的付費經過
  ▼
LAND_RESOLVE          撿起掉落聖物 → 作祟 → 捕獸夾 → 格子停留效果 → 星座停留效果
  ▼
DEFERRED_MOVE         經過／停留產生的位移在此執行（最多連鎖 1 次）
  ▼
POST_MOVE_ACTIONS     自由行動時段 B：若移動前沒打大牌可打 1 張；可使用「自己的回合」道具、
                      發動角色技能（若本圈尚未使用）；按「結束回合」離開
  ▼
ACTION_END            星座的行動結束效果（例如射手）
  ▼
TURN_END
  ▼
BLACKOUT_CHECK        從剛結束回合的玩家起順時針，醉意 5 者依序斷片（§6.5）
  ▼
CONSTELLATION_CHECK   月相到終點：翻下一張星座、月相歸零、掉落聖物計數 +1；
  │                   已翻滿 8 張則進入最後一輪（§6.6）
  ▼
NEXT_PLAYER ──▶ TURN_START
```

**自由行動時段**：在時段 A、B 中，「自己的回合」道具可用任意張（每張各自結算完才能用下一張），角色技能每圈 1 次，大牌整個回合最多 1 張。時段 B 沒有操作超過決策超時秒數時，自動結束回合。被暫停的玩家沒有自由行動時段，只能使用反應類道具（依設計文件）。

**任何狀態中**都可能插入：

- **DUEL**（§10）：試煉之地、卡牌、技能、星座觸發。對決結束後回到原本的狀態繼續。
- **DEATH**（§6.4）：生命降到 0 時立即結算。
- **VICTORY_CHECK**（§6.6）：每個效果指令之後都檢查。

月相軌終點依人數：3 人第 9 格、4 人第 12 格、5 人第 10 格、6 人第 12 格。

### 6.3 擲骰視窗

依設計文件「骰子類道具」規則：

1. **擲骰前**：擲骰者先決定是否使用自己的擲骰前道具；之後其他人可依序決定是否對這次擲骰使用侏儒骰（擲骰者用了王權骰時不能）。
2. **擲骰**：伺服器擲骰，鎖定「原本擲出的點數」（最後一次實際擲出的骰面），立即結算依原始點數觸發的效果（賭徒莊家眼、牡羊負面、射手負面、水瓶、天秤負面、雙魚負面）。
3. **擲骰後**：從擲骰者開始順時針一輪，每人可使用擲骰後骰子道具，繞完定案。

**數位版規定（節奏與防外洩）**：

- 玩家可在手機上為每張骰子類道具預設「每次詢問／不使用」（骰子道具是否值得用要看點數，因此不提供「自動使用」）。
- **擲骰前**：只有擲骰者與持有侏儒骰者會被詢問。
- **擲骰後**：伺服器依順時針順序處理每位活人，但**只對「有可用擲骰後道具且偏好為每次詢問」的人停下等待**；其他人在伺服器端立即略過。
- 為了不讓等待時間洩漏誰有道具，大螢幕上整個擲骰後階段**一律顯示固定 2 秒的「命運流轉中」演出**；有人在決定時才延長，延長時不顯示是誰在決定。
- 實際等待上限為決策超時秒數；逾時視為不使用。

**擲骰者與移動者**：一般情況兩者是同一人。吟遊詩人「謠言」時，**擲骰者**是吟遊詩人（只能使用對象為「他人」或「任何人」的骰子類道具，依設計文件），**移動者**是被指定的玩家；依原始點數觸發的「移動擲出 X 的人」類效果作用在移動者身上。

**多人擲骰**（賭場、骰子對決、群杖亂舞等）：每位擲骰者依座位順序各自走完擲骰前步驟並擲出點數；全部擲完後，從發起者開始順時針一輪處理擲骰後道具，每人可對任一擲骰者使用（照道具對象限制），繞完定案（依設計文件賭場規則）。

**已確認（2026-12-14）**：每人每次擲骰，擲骰前與擲骰後**各可使用 1 張**骰子類道具（擲骰前只限擲骰者本人與侏儒骰，見上）。護符骰、王權骰計入其所屬時機的那 1 張。

### 6.4 死亡、亡魂與復活

**死亡**（生命 ≤ 0，且沒有替身人偶觸發）：

1. 多人同時死亡：從當前行動玩家起順時針逐一結算。
2. 晶石：其他玩家造成的死亡，造成者拿走一半（無條件捨去），其餘還銀行；其他原因全部還銀行。
3. 酒館全部變回無主（遺囑例外：保留 1 間為「遺囑酒館」）；醉意歸 0。
4. 持有的聖物掉在死亡格，`switchesElapsed = 0`。
5. 手牌換魂火：大牌只要有 1 張以上換 4（審判不換，蓋回保留並設為公開）；道具先自選棄 1 張，其餘依等級換（普通 1、稀有 1、史詩 2、傳說 2，道具部分上限 3），亡魂道具保留；換到的魂火總計最多 4。
6. 清除死者身上的狀態：神罰、謠言、結盟等。

**亡魂回合**：推進月相 →（魂火 ≥ 7 則復活）→ 可打出審判或使用亡魂道具 → 擲 D8 前進，只有墓園 +2、神殿 +1、試煉之地（亡魂對決）有效 → 每 3 次亡魂行動額外 +1 魂火。

**作祟**：活人自己的移動停在亡魂所在格（含被直接放到該格），活人喝 1、亡魂 +1 魂火；亡魂停在活人所在格也算作祟；祭司不受影響。

**復活**（魂火達 7、審判、還魂符）：回起點，生命 4、晶石 5、醉意 2、魂火 0，不領起點 +4；技能視為已重置；冥河渡資照牌面兌換。

### 6.5 斷片

回合結束時，從剛結束回合的玩家起順時針，醉意為 5 的每位玩家：抽 1 張小牌，由**下家**（左手邊最近的活人）決定是否轉向以及牌上所有選擇，結算後醉意歸 0。持有晨星聖杯者例外，由自己決定（依設計文件）。回合中途醉意到 5 不會立刻斷片。

數位版做法：`DecisionRequest.responderPlayerId` 設為下家，`subjectPlayerId` 為斷片者；手機端代理介面見 §12.4。

### 6.6 勝利條件

| 勝利 | 成立時機 | 判定 |
| --- | --- | --- |
| 聖物勝利 | 任何時刻 | 見 §7.4 |
| 淘汰勝利 | 其他所有玩家同時是亡魂時記錄 `eliminationCandidateId`；到該玩家下一次行動開始時仍成立即獲勝；期間有人復活就清除紀錄 | 狀態欄位 `eliminationCandidateId: string \| null`（§8.5） |
| 分數勝利 | 已翻開 8 張星座後要再切換時進入最後一輪；進行到起始玩家的上家行動完畢後計分（若要切換時正好是起始玩家的上家行動完畢，立即計分） | 綜合分數＝晶石＋擁有酒館買價＋持有聖物面值；只算活人；同分醉意低者勝，再同分並列 |

### 6.7 反應類道具

**已定案（2026-12-15）**：反應類道具（解酒草、木盾、煙霧彈、醉鬼的帳單、沉默符、守護符文、護符骰等）以「預設規則」觸發。

1. 玩家取得反應道具時，手機提示設定偏好；之後可隨時在手牌上修改（`C2S_SET_REACTION_PREFS`）：
   - **自動使用**：條件成立時伺服器直接使用，不停下。
   - **不使用**：條件成立時略過。
   - **每次詢問**：條件成立時發 `REACTION_ITEM_WINDOW` 決策請求給持有者。
2. 預設值依道具類型：解酒草、木盾、替身類＝自動使用；需要選對象或時機的（醉鬼的帳單、沉默符、煙霧彈、守護符文、護符骰）＝每次詢問。
3. 條件成立時，伺服器依「事件主體 → 順時針其他玩家」順序檢查所有持有可用反應道具的人；同一事件每人最多用 1 張反應道具（依卡面另有規定者除外）。
4. **防外洩**：只要有人是「每次詢問」，大螢幕一律顯示同樣的「命運流轉中」演出，不顯示是誰在決定；沒有人需要詢問時不停頓。
5. 處女座負面（每使用一次道具喝 1）對自動使用的道具同樣生效；這杯在道具效果結算完後才喝（依設計文件）。
6. 斷片代理期間，被代理者的反應道具仍依其偏好處理；偏好為「每次詢問」時，詢問送給**被代理者本人**（道具是他的，不交給下家）。

## 7. 棋盤、移動與經濟

### 7.1 棋盤資料

第一版只有 `CLASSIC_28`，格子資料存在 `packages/catalog/data/board-classic-28.json`，內容逐格依設計文件「棋盤」與「格子效果」表，不在本文件重抄。程式內所有格子查詢一律透過 `BoardIndex`（起點、神殿、黑市、墓園集合、工會集合、各街區酒館），不得寫死格號，以便未來擴充彈性地圖（§18）。

### 7.2 兩種移動

| 類型 | 例子 | 經過效果 | 越過起點收入 | 越過神殿勝利 | 停在目的格 |
| --- | --- | --- | --- | --- | --- |
| 逐格移動 | 擲骰移動、「前進／後退 N 格」 | 觸發 | 向前才有 | 向前才算 | 觸發停留效果 |
| 直接放置 | 移動到某格、傳送、交換位置 | 不觸發 | 無 | 不算 | 算「停在該格」：觸發停留效果、撿聖物、作祟；放到神殿可護送獲勝（§7.4） |

「不觸發」的移動：停下與經過的格子都不觸發，但經過起點仍有收入，聖物持有者經過或停在神殿仍照常獲勝（依設計文件）。後退或反方向經過起點沒有收入，技能照常重置。

### 7.3 逐格移動的結算順序

1. 逐格前進，記錄 `passedTiles`（**不含出發格，也不含停下的格子**）與 `passedPlayers`。
2. 每經過一格就檢查聖物勝利（§7.4）；成立立即結束。
3. 棋子停下後，依經過順序結算「經過」效果。其中需要玩家決策的（付 5 晶石經過神殿抽大牌、經過工會、經過黑市購買）在此依序發出 `PAY_TO_PASS` 決策請求。大螢幕在棋子停下後才逐一顯示這些詢問，**不在移動動畫中途停下**。
4. 經過效果中產生的位移延後到停留效果結算完才執行。
5. 結算停留效果（§6.2 LAND_RESOLVE 的順序）。
6. 執行延後的位移，算 1 次連鎖；連鎖上限 1 次，超過的移動不執行、同一張牌的其他效果照常結算。撿起掉落聖物回起點、亡魂復活回起點不受連鎖上限限制。

### 7.4 聖物護送

每件聖物記錄護送模式：

```ts
type EscortMode = 'DIRECT' | 'CHECKPOINT';
// DIRECT：在黑市購買、世界正位取得 → 向前經過或停在神殿即獲勝
// CHECKPOINT：撿起掉落聖物、世界逆位取得 → 先向前經過或停在神殿（只記檢查點，不獲勝），
//             再向前經過或停在起點才獲勝
```

- 只有**向前移動或直接放置**算數；後退或反方向移動（愚者逆位、戰車逆位、雙魚）經過或停在神殿都不獲勝。
- 卡牌造成的向前移動或直接放置也可以讓持有者獲勝。
- 每人最多持有 1 件聖物；三件可由不同人同時持有。
- 掉落：持有者死亡時掉在該格；第一個停在該格的活人（已持有聖物者除外）撿起一件並傳送到起點（算停在起點，領 +4、重置技能），該格停留效果不結算。掉落後的第二次星座切換仍無人撿，回到黑市展示列（可暫時超過 5 張，超過時不補牌）。每件聖物各自計數。

### 7.5 經濟規則摘要（細節依設計文件）

- 起點：經過或停在 +4 晶石（摩羯負面時沒有）。
- 酒館買價：熱門 5、普通 4、冷門 3；別人的酒館：你喝 1、地主從銀行領 2；同區兩間同一地主：喝 2、領 3；自己的酒館領 1。
- 黑市：每次造訪只能買 1 樣。道具停留便宜 2、經過付原價；聖物停留付售價、經過付售價 +2。道具售價：普通 3、稀有 5、史詩 7、傳說 9。聖物售價 15／17／19（6 人局 12／14／16），計分面值為基本售價 +2（17／19／21）。折扣可疊加，酒館與聖物最低 2、道具最低 1。
- **賭場**：停在賭場的人押 1～3 晶石或不開局；其他活人依順時針選擇跟注（同額，不能加碼）或不跟。押注者各擲 D8，可用骰子類道具（規則同設計文件）；最大者拿走全部；**平手平分，除不盡的餘數歸銀行**；**沒有人跟注時退回押注**。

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

## 9. 效果系統（卡表與 DSL）

### 9.1 設計原則

- **卡表是資料**：所有角色、星座、塔羅、道具、聖物的數值與效果定義在 `packages/catalog` 的 JSON，啟動時用 Zod 校驗。
- **DSL 只處理常見效果**：數值增減、抽牌、狀態、移動、對決、條件分支、玩家選擇。
- **複雜效果用手寫處理器**：DSL 允許 `{ op: 'SCRIPT', handlerId }` 指向 `packages/game-rules/src/handlers/` 中的 TypeScript 函數。手寫處理器同樣只能透過效果堆疊與 `pending` 和玩家互動，不得自行等待。
- **先驗證再定案**：在實作 DSL 之前，先挑 10 張最複雜的牌（世界、命運之輪、愚者、交換契約、沉默符、護符骰、王權骰、盜運骰、醉鬼的帳單、遺囑）寫成卡表，確認 DSL 夠用才凍結 schema。

### 9.2 目標選擇器

```ts
export interface TargetSelector {
  group:
    | 'SELF' | 'OTHER_ALIVE' | 'ALL_ALIVE' | 'OTHER_GHOSTS' | 'ALL_PLAYERS'
    | 'SAME_TILE_ALIVE' | 'NEXT_ALIVE' | 'PREV_ALIVE' | 'NEAREST_ALIVE'
    | 'RICHEST_ALIVE' | 'POOREST_ALIVE' | 'HIGHEST_SCORE_ALIVE' | 'LOWEST_SCORE_ALIVE'
    | 'LOWEST_HP_ALIVE' | 'RELIC_HOLDERS' | 'PASSED_PLAYERS' | 'EVENT_ACTOR' | 'ALLIED_PARTNER';
  count: number | 'ALL';
  chooser: 'AUTO' | 'EXECUTOR' | 'SUBJECT';
  tieBreak?: 'ROLL_D8' | 'CLOCKWISE_NEAREST' | 'CHOOSER' | 'ALL_TIED'; // 設計文件：「最多／最少」平手擲 D8
  respect?: ('HERMIT' | 'MONASTERY' | 'DUEL_IMMUNE' | 'PRIEST_GHOST_IMMUNE')[];
  ifNone?: 'SKIP' | 'SELF';
}
```

「下家／上家／左右」一律跳過亡魂；比較類（最多、最少、最低）只算活人。

### 9.3 效果指令

```ts
export type EffectPrimitive =
  | { op: 'MODIFY_STAT'; target: TargetSelector; stat: 'HP' | 'DRUNK' | 'CRYSTALS' | 'SOUL_FIRE';
      amount: number | ValueRef; source?: 'ALCOHOL' | 'DUEL' | 'TRAP' | 'TILE' | 'CARD'; noChain?: boolean }
  | { op: 'SET_STAT'; target: TargetSelector; stat: 'HP' | 'DRUNK' | 'CRYSTALS' | 'SOUL_FIRE'; value: number | ValueRef }
  | { op: 'TRANSFER'; from: TargetSelector; to: TargetSelector; stat: 'CRYSTALS' | 'SOUL_FIRE';
      amount: number | 'HALF_FLOOR' | 'ALL' }                       // 不超過實際持有量
  | { op: 'MOVE'; target: TargetSelector;
      kind: 'STEP_FORWARD' | 'STEP_BACKWARD' | 'PLACE' | 'SWAP';
      steps?: number | ValueRef; tile?: TileRef; trigger: boolean }
  | { op: 'CARD'; target: TargetSelector;
      action: 'DRAW' | 'CHOOSE_N_OF_M' | 'PEEK_AND_ROTATE' | 'ROTATE' | 'REVEAL'
            | 'STEAL_RANDOM' | 'STEAL_CHOOSE' | 'DISCARD_CHOOSE' | 'DISCARD_RANDOM'
            | 'DISCARD_ALL_AND_REDRAW' | 'GIVE' | 'SWAP_HANDS' | 'REMOVE_FROM_GAME';
      deck: 'MINOR' | 'MAJOR' | 'ITEM' | 'TARGET_ITEMS' | 'TARGET_MAJORS';
      count: number; inspect?: number; filterRarity?: ItemRarity[] }
  | { op: 'STATUS'; target: TargetSelector; statusId: string; expires: StatusInstance['expires'] }
  | { op: 'DUEL'; attacker: TargetSelector; defender: TargetSelector;
      minigame: 'ROLL_D8' | 'CHOOSER_PICKS' | 'ROLL_TWO_PICK_ONE'; mode: 'NORMAL' | 'HONOR' | 'POWER' | 'GHOST';
      winnerBonus?: EffectPrimitive[]; loserExtra?: EffectPrimitive[] }
  | { op: 'BOARD'; action: 'PLACE_TRAP' | 'DESTROY_TAVERN' | 'SEIZE_TAVERN' | 'CLAIM_RELIC' | 'REVIVE';
      target?: TargetSelector; tile?: TileRef }
  | { op: 'IF'; check: Condition; then: EffectPrimitive[]; else?: EffectPrimitive[] }
  | { op: 'CHOOSE'; chooser: 'EXECUTOR' | 'SUBJECT'; options: { label: string; effects: EffectPrimitive[] }[] }
  | { op: 'ROLL'; die: DieType; storeAs: string }                  // 例：孤注一擲、群杖亂舞
  // ── 擲骰視窗專用 ──
  | { op: 'DICE_SET_TYPE'; die: DieType }                          // 巨人骰 D12、侏儒骰 D4
  | { op: 'DICE_ROLL_TWO_PICK' }                                   // 雙生骰
  | { op: 'DICE_REROLL' }                                          // 命運重擲
  | { op: 'DICE_EXPLODE'; maxExtra: 2 }                            // 爆擊骰
  | { op: 'DICE_SET_VALUE'; chooser: 'EXECUTOR' }                  // 欽定骰
  | { op: 'DICE_ADJUST'; delta: number | ValueRef }                // 擲骰後加減
  | { op: 'DICE_INVERT' }                                          // 翻轉：該骰最大值 +1 − x
  | { op: 'DICE_CANCEL_ITEM' }                                     // 護符骰（時機：反應）
  | { op: 'DICE_SWAP_RESULT'; with: TargetSelector }               // 盜運骰：比較中與另一方交換結果
  | { op: 'DICE_LOCK_OTHERS' }                                     // 王權骰
  // ── 事件改寫（只能在 *_BEFORE 鉤子中使用）──
  | { op: 'EVENT_MODIFY'; field: 'amount'; delta?: number; set?: number; min?: number }
  | { op: 'EVENT_REDIRECT'; to: TargetSelector }                   // 醉鬼的帳單：轉給別人喝
  | { op: 'EVENT_CANCEL' }
  // ── 逃生口 ──
  | { op: 'SCRIPT'; handlerId: string; params?: Record<string, unknown> };
```

各骰子道具的實際效果、對象與時機以設計文件道具表為準；上表只是說明需要哪些能力。

### 9.4 事件鉤子

```ts
export type GameEventType =
  | 'TURN_START' | 'TURN_END'
  | 'DICE_RAW_ROLLED'
  | 'PASS_TILE' | 'PASS_PLAYER' | 'LAND_TILE'
  | 'DRINK_BEFORE' | 'DRINK_AFTER'
  | 'DAMAGE_BEFORE' | 'DAMAGE_AFTER' | 'LETHAL_DAMAGE'
  | 'ITEM_USED' | 'TAROT_DRAWN'
  | 'DUEL_START' | 'DUEL_SETTLED'
  | 'TAVERN_RENT_PAID' | 'PURCHASE_PRICE'
  | 'DEATH' | 'REVIVE'
  | 'CONSTELLATION_SWITCH';

export interface HookDefinition {
  hookId: string;
  on: GameEventType;
  scope: 'OWNER' | 'ANY_ACTOR';   // OWNER：只在持有者是事件主體時；ANY_ACTOR：全場（星座光環）
  priority: 100 | 200 | 300 | 400;
  when?: Condition;               // 例：{ rawRollIsMax: true }、{ rawRollIn: [4, 5] }、{ tileType: 'GRAVEYARD' }
  consume?: boolean;              // 觸發後棄置來源道具
  effects: EffectPrimitive[];
}
```

**優先級**（同 v1 精神，改為可執行定義）：

| 優先級 | 用途 | 例 |
| --- | --- | --- |
| 100 | 基礎數值修正（改寫事件 `amount`） | 晨星聖杯喝酒量 −1（最低 0）、木盾減傷 2 |
| 200 | 環境與星座加成 | 金牛收租 +2、獅子負面敗方多失去 1 生命 |
| 300 | 替代、轉移、取消 | 醉鬼的帳單轉喝、替身人偶免死、護符骰取消道具 |
| 400 | 事後連鎖 | 處女負面用道具後喝 1、戀人陪喝、雙子負面下家陪喝（`noChain`） |

同優先級時，依「事件主體 → 順時針其他玩家」的座位順序執行。

### 9.5 範例（修正版）

**晨星聖杯**（改寫事件，而不是直接改醉意）：

```json
{
  "hookId": "RELIC_CHALICE_DRINK_REDUCE",
  "on": "DRINK_BEFORE", "scope": "OWNER", "priority": 100,
  "effects": [ { "op": "EVENT_MODIFY", "field": "amount", "delta": -1, "min": 0 } ]
}
```

**替身人偶**（印刷清單：史詩、1 張；用 `SET_STAT` 而非 +1）：

```json
{
  "templateId": "ITEM_33_SUBSTITUTE_DOLL",
  "hook": {
    "hookId": "ITEM_SUBSTITUTE_DOLL_SAVE",
    "on": "LETHAL_DAMAGE", "scope": "OWNER", "priority": 300, "consume": true,
    "effects": [
      { "op": "EVENT_CANCEL" },
      { "op": "SET_STAT", "target": { "group": "SELF", "count": 1, "chooser": "AUTO" }, "stat": "HP", "value": 1 }
    ]
  }
}
```

**改骰型時的點數判定（已確認，2026-12-14）**：與天秤座規則一致，卡面以 D8 寫成的點數條件，在改用侏儒骰（D4）或巨人骰（D12）時，一律換算成該骰的相對位置：「擲出 8」＝擲出該骰最大值；「擲出 7 或 8」＝擲出該骰最大的兩面；「擲出 1」維持 1。**中間值同樣換算（已確認，2026-12-15）**：「擲出 4 或 5」＝該骰正中間的兩面（D4 為 2、3；D8 為 4、5；D12 為 6、7）。DSL 以 `rawRollIsMax`、`rawRollTopN`、`rawRollMiddle2` 等相對條件撰寫，不寫死數字。

**水瓶座**（設計文件：正面「任何擲骰擲出 8，得 2 晶石」，負面「任何擲骰擲出 1，喝 1」；v1 誤寫為 +3 晶石且只限移動骰）：

```json
{
  "constellationId": "AQUARIUS",
  "hooks": [
    { "hookId": "AQUARIUS_POS", "on": "DICE_RAW_ROLLED", "scope": "ANY_ACTOR", "priority": 200,
      "when": { "rawRollIsMax": true },
      "effects": [ { "op": "MODIFY_STAT", "target": { "group": "EVENT_ACTOR", "count": 1, "chooser": "AUTO" }, "stat": "CRYSTALS", "amount": 2 } ] },
    { "hookId": "AQUARIUS_NEG", "on": "DICE_RAW_ROLLED", "scope": "ANY_ACTOR", "priority": 200,
      "when": { "rawRollIn": [1] },
      "effects": [ { "op": "MODIFY_STAT", "target": { "group": "EVENT_ACTOR", "count": 1, "chooser": "AUTO" }, "stat": "DRUNK", "amount": 1, "source": "ALCOHOL" } ] }
  ]
}
```

`DICE_RAW_ROLLED` 涵蓋所有擲骰（移動、賭場、對決用骰、卡牌要求的擲骰），並以「原本擲出的點數」判定（設計文件通用規則：雙生骰取選定的那顆、重擲以新骰面為準、爆擊骰取第一顆、欽定骰指定的數字視為擲出）。

### 9.6 卡表啟動校驗

1. 塔羅：大牌 22 張（0～21）、小牌 56 張（4 花色 × 14），每張都有正位與逆位定義。
2. 道具：**42 種模板，張數加總 91**，各模板張數、等級、類別與 `印刷清單.csv` 完全一致（建置時自動比對 CSV）。售價依等級：普通 3、稀有 5、史詩 7、傳說 9。
3. 角色 6、星座 12、聖物 3，ID 不重複。
4. 所有 `statusId`、`handlerId` 都必須存在於白名單／處理器登錄表。
5. 每個 DSL 範例都有對應的單元測試。

### 9.7 卡表建檔與核對流程

卡表是實作中最大的資料工作量（78 張塔羅 × 正逆位、42 種道具、12 星座、6 角色、3 聖物、28 格）。流程：

1. **自動抽取**：`tools/catalog-import` 讀取設計文件（docx）中的表格與 `印刷清單.csv`，產出每張牌的「原文欄位」JSON（名稱、等級、時機、對象、張數、正位文字、逆位文字）。原文一律保留，作為手機與大螢幕顯示的說明文字。
2. **效果編碼**：由開發者為每張牌撰寫 `effects`（DSL 或 `SCRIPT` 處理器）。每張牌一個檔案，檔頭附原文，方便對照。
3. **核對**：每張牌至少一個單元測試，測試名稱直接引用卡面原文；另由一位非撰寫者逐張對照原文抽查，核對結果記在 `catalog/REVIEW.md`。
4. **差異偵測**：設計文件更新時重新執行步驟 1，若某張牌的原文變了，建置失敗並列出需要重新核對的牌。

## 10. 對決與小遊戲

### 10.1 對決來源與結果（依設計文件）

- 來源：停在試煉之地、聖殿騎士裁罪、小牌（寶劍王牌、寶劍五、寶劍騎士、寶劍國王）、大牌（力量）、星座（牡羊負面、獅子正面）、亡魂停在試煉之地。
- 試煉之地的對手依設計文件的順序判定（聖物持有者優先 → 另一格試煉之地上的玩家 → 最近的玩家）；伺服器算出合法對手，需要選擇時發 `CHOOSE_TARGET_PLAYER`。

| 對決類型 | 輸家 | 贏家 |
| --- | --- | --- |
| 一般對決 | 失去 3 生命（聖物持有者失去 4）並喝 1 | +1 晶石 |
| 力量正位 | 失去 4 生命但最少留 1（取代一般結果，不受獅子負面加成）；發起者落敗時照一般對決 | 照一般對決 |
| 榮耀之鬥（獅子正面） | 不扣生命；喝 1，給贏家 4 晶石 | 從輸家拿 4 晶石 |
| 亡魂對決 | 活人輸：喝 1，不扣生命；亡魂輸：沒有損失 | 亡魂贏：+2 魂火 |

卡牌寫明的獎懲（例如寶劍王牌「對手多失去 1 生命」）在一般結果之外另外結算。飛刀、磨刀石、木盾、權杖七等修正依各自卡面，於 `DUEL_START`／`DAMAGE_BEFORE` 鉤子處理。

> v1 寫成「敗方扣 2 生命、聖物持有者扣 4」「亡魂輸了 −1 魂火」「榮耀之鬥勝者 +2 晶石 −1 醉意」，皆與設計文件不符，v2 已更正。

### 10.2 小遊戲的數位版做法

**已定案：第一版小遊戲在線下進行，手機只回報結果。** 例外是骰子對決與騙子骰：它們會用到存在手機裡的骰子類道具，所以由伺服器擲骰。

| D8 | 名稱 | 線下玩法（設計文件） | 數位版做法 |
| --- | --- | --- | --- |
| 1 | 拔劍決鬥 | 旁觀者喊「拔劍！」，先拍桌面的人贏；喊之前拍算輸 | 大螢幕顯示規則；線下進行；回報結果 |
| 2 | 符文猜拳 | 剪刀石頭布，三戰兩勝；出拳前可放話 | 同上 |
| 3 | 停錶 | 兩人不看螢幕默數 7 秒按停，最接近者贏 | 同上（可用手機內建碼錶，不經過本系統） |
| 4 | 點酒單 | 輪流接龍複誦酒名再加 1 個，先錯者輸 | 同上 |
| 5 | 骰子對決 | 兩人各擲 D8，點數大者贏；可用骰子類道具 | **伺服器擲骰**，套用擲骰視窗（§6.3）；自動判定 |
| 6 | 笑面騎士 | 對視，旁觀者逗笑，先笑或先移開視線者輸 | 大螢幕顯示規則；線下進行；回報結果 |
| 7 | 騙子骰 | 各蓋 1 顆 D8，輪流喊「兩顆合計至少 X」直到有人喊「抓」；只能用自己的擲骰前道具 | （已確認）**伺服器擲骰**並只把點數私下送給本人手機；喊價在線下口頭進行；喊「抓」後由任一方手機按「開杯」，大螢幕揭曉兩顆點數，雙方回報誰喊錯 |
| 8 | 拍七 | 輪流從 1 數，7 的倍數或含 7 要拍手；出錯或停頓超過 3 秒者輸 | 大螢幕顯示規則；線下進行；回報結果 |

- 小遊戲編號由伺服器擲 D8 決定（此次擲骰不能用骰子類道具）；卡牌或技能寫「選小遊戲」時，發 `CHOOSE_OPTION` 給指定的人。
- 自訂小遊戲：房規可把任幾個編號換成自訂名稱與說明（§14）；數位版一律以「線下進行＋回報結果」處理。
- 因為騙子骰由伺服器擲骰，設計文件的「沒有酒杯時的替代遮蔽」在數位版不需要。

### 10.3 平手

依設計文件：平手時再比一次；再平手時伺服器替雙方各擲 D8 比大小，平手就重擲到分出勝負（不能使用骰子類道具）。回報介面提供「平手」選項；第二次回報平手後自動進入擲 D8。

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

## 14. 房規

```ts
export interface HouseRulesConfig {
  penaltyTheme: 'ALCOHOL_STANDARD' | 'NON_ALCOHOL_PARTY' | 'PURE_BOARDGAME';
  //   ALCOHOL_STANDARD：大螢幕顯示「喝 1 杯」
  //   NON_ALCOHOL_PARTY：改顯示「喝 1 口飲料或做 1 個小懲罰」
  //   PURE_BOARDGAME：不顯示實體喝酒提示
  //   三種模式下醉意軌與斷片規則完全相同
  decisionTimeoutSec: 20 | 30 | 45;
  customMinigames?: Partial<Record<MinigameId, { title: string; description: string }>>;
  roleMode: 'RANDOM' | 'PICK';
  //   RANDOM（預設）：開局時隨機分配角色，依設計文件
  //   PICK（數位版規定）：玩家在大廳自選角色，先選先得，同一角色只能一人；
  //     房主切回 RANDOM 時清除所有人的選擇；座位順序兩種模式都在開局時隨機決定
}
```

開局條件：3～6 人就座、每位玩家都已設定座位 PIN、房規合法；`PICK` 模式另需每位玩家都已選好角色。條件不滿足時房主的「開始遊戲」按鈕停用並說明原因。

## 15. 測試與驗證

### 15.1 不變量（每個效果指令後檢查）

| 編號 | 名稱 | 條件 |
| --- | --- | --- |
| INV-01 | 卡牌守恆 | 所有 zone 加總：塔羅 78（大 22、小 56）、道具 91、聖物 3；每張牌恰在一個區，且牌庫陣列與 zone 一致 |
| INV-02 | 手牌上限 | 結算完成時，道具 ≤ 4、盲蓋大牌 ≤ 2（結算中途可暫時超過，待 `DISCARD_TO_LIMIT`） |
| INV-03 | 聖物持有 | 每位玩家最多持有 1 件聖物 |
| INV-04 | 數值範圍 | 活人：0 ≤ 生命 ≤ 上限、0 ≤ 醉意 ≤ 5、晶石 ≥ 0、魂火 = 0；亡魂：生命 = 0、0 ≤ 魂火 ≤ 12 |
| INV-05 | 回合結束收斂 | 斷片檢查後，所有活人醉意 ≤ 4 |
| INV-06 | 連鎖上限 | 單次行動連鎖移動 ≤ 1；單一回合效果指令數 < 500 |
| INV-07 | 棋盤 | 所有玩家 0 ≤ 格號 < 28；每格最多 1 個捕獸夾 |
| INV-08 | 可序列化 | `JSON.parse(JSON.stringify(state))` 與原狀態深度相等 |
| INV-09 | 隱私 | 每則發往客戶端的訊息都通過外洩檢查器（§4.5） |

### 15.2 規則情境測試（固定種子）

1. 黑市買到聖物者向前經過神殿 → 立即獲勝，後續格子不結算。
2. 撿起掉落聖物者經過神殿 → **不獲勝**，只記檢查點；再經過起點 → 獲勝。
3. 聖物持有者後退經過神殿 → 不獲勝。
4. 卡牌直接放置聖物持有者到神殿 → 獲勝。
5. 斷片時下家代行，抽到「指定目標」小牌，目標可選下家本人。
6. 持有晨星聖杯者斷片 → 由自己決定。
7. 火藥桶同時炸死多人 → 從當前行動玩家順時針逐一結算，造成者分半晶石。
8. 替身人偶：生命被打到 −2 → 回到 1，不觸發死亡。
9. 晨星聖杯持有者喝 0 杯 → 醉意不變（不會變成 −1）。
10. 祭司經過墓園抽到位移小牌 → 先結算停留格，再執行 1 次連鎖移動。
11. 停在墓園的祭司 → 只觸發停留效果，不重複觸發經過效果。
12. 賭場三人押 2、兩人平手最高 → 平分 6 的部分，餘數歸銀行；無人跟注 → 退回押注。
13. 對決雙方回報不一致 → 房主收到裁決請求。
14. 擲骰視窗：全場無人持有骰子道具時，視窗仍開啟固定時間。
15. 存檔於決策請求進行中 → 還原後同一決策請求仍存在且選項相同。
16. 死亡時大牌「審判」不換魂火，蓋回保留並公開。
17. 解酒草設為「自動使用」：被要求喝 2 時少喝 2，不跳出詢問；處女負面時於結算後喝 1。
18. 醉鬼的帳單設為「每次詢問」：大螢幕只顯示「命運流轉中」，不顯示決定者。
19. 吟遊詩人謠言：吟遊詩人擲出 7，射手負面作用在移動者身上。
20. 其他玩家的動作改變狀態版本號後，本人仍在等待的決策回應被接受。
21. 淘汰勝利候選人的下次行動前有人復活 → 不獲勝。
22. 塔羅棄牌堆重洗後正逆位重新隨機。

### 15.3 模擬器

- `tools/simulator` 以隨機合法動作的機器人跑完整局（對決結果隨機回報）。
- 合併前：3、4、5、6 人各 250 局（共 1,000 局），0 次死鎖、0 次違反不變量。
- 每晚：各 2,500 局，並輸出三種勝利條件的比例、平均行動數。
- 效能目標：單局在一般筆電上 500 ms 以內（2026-12-30 放寬；實測約 280 ms）。

### 15.4 一鍵回報問題

實機試玩時，玩家發現問題當下就能回報，開發者事後可精確重現。

1. 任何玩家或房主在手機選單按「回報問題」，填一句描述（可空白），送出 `C2S_BUG_REPORT`；可附自己手機畫面的截圖。
2. 伺服器同時請大螢幕回傳當下畫面截圖（`S2C_SCREEN_SNAPSHOT_REQUEST`，Phaser 以 renderer snapshot 取得），最多等 3 秒。
3. 伺服器在 `<資料目錄>/reports/<時間>-<gameId>/` 寫入：描述與回報者、`appVersion`／`engineVersion`、本局初始種子、最新快照與完整動作紀錄、事件紀錄、伺服器最近 500 行日誌、各連線的裝置資訊（User-Agent、連線狀態）、兩張截圖。
4. 回報**不中斷遊戲**，也不寫入動作紀錄；大螢幕只顯示 2 秒小提示「已記錄問題回報」。
5. 回報資料夾只存在主機電腦，**種子不會傳給任何客戶端**（INV-09 照舊）；房主可在大廳「存檔管理」看到回報清單並匯出為 zip。
6. `tools/simulator --replay <報告資料夾>` 可直接重播到回報當下。
7. 回報資料夾與存檔適用同一保留天數（§13.7）。
