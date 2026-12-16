# P1-42 引擎修正：火藥桶同時炸死多人的結算順序

- **模組**：game-rules
- **依賴**：P1-32（重現測試 `test/regressions/pending-sc-07.test.ts`）
- **需求編號**：GAME-01（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
使用者 2026-12-16 決定開此修正任務。P1-32 發現：火藥桶同時炸死多人時，引擎從 `turnOrder[0]` 起結算死亡，而不是從當前行動玩家起順時針，與規格書不符。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §6.4 第 1、2 點（「多人同時死亡：從當前行動玩家起順時針逐一結算」；造成者拿走一半晶石、無條件捨去）、§15.2 第 7 項
- `packages/game-rules/src/ops/items.ts`（`ITEM.KEG` 處理，目前用 `alive(s)` 取目標）
- `packages/game-rules/test/regressions/pending-sc-07.test.ts`（以 `it.fails` 標示的重現測試）

## 輸入輸出合約
公開 API 不變。只改死亡結算的順序。

## 做法限制
- 同時死亡的結算順序：從當前行動玩家（`s.turnOwnerId`）起，依座位順序（`turnOrder`）順時針。
- 先查引擎是否已有「從某人起順時針」的工具函式，有就重用，不要另寫一份。
- 若其他「多人同時死亡」的來源（不只火藥桶）也有同樣問題，在回報中列出，不在本任務一併修改。
- 修好後把 `pending-sc-07.test.ts` 的 `it.fails` 改為 `it`，並移到 `test/scenarios/`（SC-07）。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 行動玩家為第 2 順位、其餘 3 人同時被炸死：`DEATH` 事件順序為從行動玩家下一位起順時針。
- [ ] A2 造成者獲得每位死者晶石的一半（無條件捨去），其餘回銀行；晶石總量守恆。
- [ ] A3 行動玩家為第 1 順位時，結果與修正前相同（既有測試不變）。
- [ ] A4 模擬器 1,000 局 0 失敗、無不變量違反。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- `packages/game-rules/src/ops/items.ts`（只限火藥桶死亡順序）
- `packages/game-rules/test/regressions/pending-sc-07.test.ts`（刪除，移到 scenarios）
- `packages/game-rules/test/scenarios/sc-07-keg.test.ts`（新增）

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
`packages/game-rules/src/ops/items.ts`、`packages/game-rules/test/scenarios/`（需 `contract-change` 標籤，人類核准）

## 不在範圍內
- 其他死亡來源的順序（只回報）
- 死亡結算的其他步驟（§6.4 第 3～6 點）

## 停下來問
見 `00_實作AI守則.md` §4。
