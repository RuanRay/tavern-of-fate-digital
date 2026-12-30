# P2-10 手機：偷看與轉向、斷片代理介面

- **模組**：mobile-controller
- **依賴**：P2-09
- **需求編號**：MOB-02、GAME-05（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
塔羅偷看時的防窺流程（遮蔽→點一下顯示→選正逆位）；斷片時下家代理的介面標示「你正在替某某決定」。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §12.3、§12.4、§6.5

## 輸入輸出合約
使用 `TAROT_ORIENTATION` 決策；代理時 DecisionRequest 會帶被代理者資訊。

## 做法限制
- 資料只來自 `S2C_VIEW`、`S2C_DECISION_REQUEST`；開發時用 `packages/protocol/fixtures/`（P1-38）。
- 手機最小字 14 px、熱區 44 px、4 px 網格（UI 規範）。
- 截圖：390×844 與 360×800 各一張附 PR；Playwright 截圖基準由人類核准後提交。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 偷看畫面預設遮蔽，點一下才顯示，再點一下蓋回（2026-12-29 修訂，原為按住）。
- [ ] A2 代理時頂部醒目標示被代理者名字與座號。
- [ ] A3 晨星聖杯持有者斷片時不出現代理（由自己決定，依伺服器資料）。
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
- 大螢幕偷看提示

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
