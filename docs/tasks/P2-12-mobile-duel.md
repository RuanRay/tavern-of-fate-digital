# P2-12 手機：對決回報、裁決、騙子骰私下點數

- **模組**：mobile-controller
- **依賴**：P2-09
- **需求編號**：DUEL-01～04（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
對決雙方回報結果；不一致時裁決者收到裁決面板；騙子骰點數只顯示在本人手機。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §10

## 輸入輸出合約
`C2S_DUEL_REPORT`、`C2S_DUEL_OPEN_CUPS`、`C2S_HOST_DUEL_VERDICT`；騙子骰點數經 `S2C_PRIVATE_EVENT`。

## 做法限制
- 資料只來自 `S2C_VIEW`、`S2C_DECISION_REQUEST`；開發時用 `packages/protocol/fixtures/`（P1-38）。
- 手機最小字 14 px、熱區 44 px、4 px 網格（UI 規範）。
- 截圖：390×844 與 360×800 各一張附 PR；Playwright 截圖基準由人類核准後提交。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 當事人看到小遊戲名稱與線下規則。
- [ ] A2 非當事人看不到回報按鈕。
- [ ] A3 騙子骰點數只出現在本人；e2e 檢查另一支手機 DOM 不含該數字。
- [ ] A4 裁決者面板顯示雙方回報。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
pnpm e2e
```

## 允許修改的檔案
- `apps/mobile-controller/src/**`
- `apps/mobile-controller/test/**`
- packages/ui-tokens/src/strings/**（只加字串）
- `e2e/tests/**`

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
無

## 不在範圍內
- 手機上玩小遊戲（列未來擴充）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
