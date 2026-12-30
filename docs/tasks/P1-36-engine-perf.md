# P1-36 引擎效能：單局從約 290 ms 降到 50 ms 內

- **模組**：game-rules
- **依賴**：P1-32、P1-37（先有重播雜湊才能證明行為沒變）
- **需求編號**：NFR-05（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> **2026-12-30：效能目標放寬為單局 500 ms 以內，現況約 280 ms 已達標，本卡不需實作。**

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
現行模擬平均每局約 289 ms（目標 50 ms，§15.3）。在**不改變任何遊戲結果**的前提下最佳化。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §15.3、§5.1
- `docs/tasks/實作筆記.md` §5
- `packages/game-rules/src/engine.ts`（每次 applyAction 做 JSON 深拷貝）、`kernel.ts`

## 輸入輸出合約
公開 API 簽章不變。`applyAction` 仍不得修改輸入 state（純函式）。

## 做法限制
- 先量測：用 `node --cpu-prof` 跑 `pnpm sim --per 25`，把前 10 名熱點附在回報。
- 常見方向：深拷貝改成結構共享或只拷貝會改的子樹；不變量檢查只在測試模式每步跑。不得關掉測試模式的不變量檢查。
- 每一項最佳化都要用 P1-37 的重播雜湊證明 1,000 局結果與最佳化前**逐局相同**。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 `pnpm sim --per 250` 平均每局 ≤ 50 ms（回報附機器規格與三次量測）。
- [ ] A2 1,000 局最終狀態雜湊與最佳化前完全相同（附比對腳本輸出）。
- [ ] A3 新增測試：`applyAction` 呼叫後輸入 state 的 JSON 與呼叫前相同（抽 200 步）。
- [ ] A4 引擎既有 19 個測試與全部情境測試仍通過。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- `packages/game-rules/src/engine.ts`
- `packages/game-rules/src/kernel.ts`
- `packages/game-rules/src/simulate.ts`
- `packages/game-rules/test/perf.test.ts`

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
`packages/game-rules/src/` 上列三個檔案（需人類核准）

## 不在範圍內
- 改任何規則行為
- 改卡牌處理器
- 改投影格式

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
