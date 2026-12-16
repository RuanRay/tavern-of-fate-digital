# P1-40 房規：房主停用部分小遊戲（合約變更＋引擎）

- **模組**：protocol + game-rules
- **依賴**：無
- **需求編號**：GAME-01、LOB-04（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
使用者 2026-12-16 確認（實作筆記 §4 第 11 項改為 B）：新增房規讓房主停用 8 種小遊戲中的某幾種。對決擲出被停用的小遊戲時重擲。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §10.1、§10.2、§14
- `packages/protocol/src/house-rules.ts`
- `packages/game-rules/src/ops/duel.ts`（階段 3：決定小遊戲，`ROLL`／`ROLL_TWO`／自選三種方式）

## 輸入輸出合約
`HouseRulesConfigSchema` 新增 `disabledMinigames: z.array(z.enum(['1',…,'8'])).max(6).optional()`（**至少保留 2 種可用**，Zod refine 檢查）；`DEFAULT_HOUSE_RULES` 不含此欄位＝全部可用。舊存檔沒有此欄位時視為全部可用。

## 做法限制
- 規劃預設（使用者未另外指定，可再改）：擲出被停用的小遊戲 → 重擲直到可用；「擲兩顆選一」時兩顆都停用就整組重擲，只有一顆可用就直接用那一種；自選時只列可用的。
- 重擲必須用 `state.rng`，並在事件中寫「擲出 N（已停用），重擲」。
- 騙子骰（7）也可以停用。
- 這是合約變更：protocol 型別變動後，手機房規畫面由 P2-07 跟進。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 停用 {1,2,3}：模擬 500 場對決，小遊戲從不出現 1～3。
- [ ] A2 只留 2 種可用：自選只列這 2 種；擲兩顆選一照上述規則。
- [ ] A3 嘗試停用 7 種 → Zod 拒絕（`INVALID`）。
- [ ] A4 沒有此欄位的舊房規與舊存檔照常運作。
- [ ] A5 同種子重播結果相同（重擲也走 rng）。
- [ ] A6 模擬器 1,000 局（隨機停用 0～6 種）0 失敗。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- `packages/protocol/src/house-rules.ts`
- `packages/game-rules/src/ops/duel.ts`
- `packages/game-rules/test/regressions/rule-11-minigame-disable.test.ts`
- `packages/protocol/test/**`

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
`packages/protocol/src/house-rules.ts`、`packages/game-rules/src/ops/duel.ts`（需 `contract-change` 標籤，人類核准）

## 不在範圍內
- 手機房規設定畫面（P2-07 驗收 A7）
- 大螢幕顯示停用清單

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
