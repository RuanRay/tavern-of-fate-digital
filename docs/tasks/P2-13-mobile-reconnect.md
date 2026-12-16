# P2-13 手機：斷線三階段、重連摘要、換機接管畫面

- **模組**：mobile-controller
- **依賴**：P2-08、P2-04
- **需求編號**：MOB-05、RES-02（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
斷線時依 §12.5 三階段顯示；重連後顯示數值變化摘要；換機接管的輸入畫面與被撤銷畫面。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §12.5、§13.2

## 輸入輸出合約
摘要只比較斷線前後收到的兩份 `S2C_VIEW`（顯示差異，不推算規則）。

## 做法限制
- 資料只來自 `S2C_VIEW`、`S2C_DECISION_REQUEST`；開發時用 `packages/protocol/fixtures/`（P1-38）。
- 手機最小字 14 px、熱區 44 px、4 px 網格（UI 規範）。
- 截圖：390×844 與 360×800 各一張附 PR；Playwright 截圖基準由人類核准後提交。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 斷網 5 秒恢復 → 回到最新畫面並顯示摘要（e2e）。
- [ ] A2 收到 `S2C_SEAT_REVOKED` → 顯示「此座位已由另一支手機接手」並停止重連。
- [ ] A3 接管碼輸入畫面有 6 位數與座位 PIN 欄位。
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
- 本卡以外的一切

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
