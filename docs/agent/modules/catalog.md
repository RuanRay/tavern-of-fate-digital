# 模組：catalog（卡表與棋盤資料）

**路徑**：`packages/catalog`、`tools/catalog-import`｜**依賴**：無內部套件｜**schema**：卡牌批次 0 後凍結

## 職責
- 角色 6、星座 12、塔羅 78、道具 42 種 91 張、聖物 3、棋盤 28 格的靜態資料與效果定義（JSON）。
- Zod schema 與啟動校驗（規格書 §9.6）；與 `印刷清單.csv` 自動比對。
- 原文抽取、雜湊與差異偵測（§9.7）。

## 不負責
- 執行效果（屬於 game-rules）。手寫處理器放在 game-rules。

## 必讀
- `03_卡牌建檔規範.md`（本模組的主要規則）
- 設計文件對應段落（任務卡會貼原文）

## 驗收
- 校驗全部通過；道具張數加總 91，各模板與 CSV 一致。
- 每張牌的 `sourceHash` 與原文一致；`REVIEW.md` 有核對紀錄。

---

# 規格書摘錄（v2.4，自動產生，勿手改）

> 以下由 `split.py` 從規格書 v2.4 原文擷取，章節編號保留原編號。規格書更新時重新產生。

### 7.1 棋盤資料

第一版只有 `CLASSIC_28`，格子資料存在 `packages/catalog/data/board-classic-28.json`，內容逐格依設計文件「棋盤」與「格子效果」表，不在本文件重抄。程式內所有格子查詢一律透過 `BoardIndex`（起點、神殿、黑市、墓園集合、工會集合、各街區酒館），不得寫死格號，以便未來擴充彈性地圖（§18）。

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

### 19.1 數位用素材缺口

| 素材 | 現況 | 需要 |
| --- | --- | --- |
| 塔羅 78 張 | 有（`06_塔羅/插圖_風格B`） | 產生螢幕用縮圖 |
| 角色 6 名 | 有插畫與角色卡 | 產生頭像裁切 |
| 道具 42 種 | 有印刷檔 | 產生縮圖 |
| 星座 12 張 | 只有牌背 | **缺 12 張牌面插圖** |
| 聖物 3 件 | 一張三合一插圖 | 切成 3 張 |
| 棋盤與格子 | 棋盤底圖、2 張格子插圖 | 依 28 格與 11 種格子類型確認是否足夠 |
| 音樂 4 段、音效約 10 種 | **完全沒有** | 委託製作或購買授權 |
| 介面圖示 | 有類別圖示與等級框 | 數值圖示（血瓶、酒杯、晶石、魂火）待製作 |
