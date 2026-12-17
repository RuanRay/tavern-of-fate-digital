# P2-07 手機：加入流程、大廳、房規設定

- **模組**：mobile-controller
- **依賴**：P1-38（fixtures）；接真伺服器需 P2-01
- **需求編號**：LOB-02、LOB-04、LOB-05、LOB-07（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
掃碼後輸入房間 PIN、暱稱、座位 PIN 加入；大廳顯示座位與角色（RANDOM／PICK 兩種房規）；房主可改房規、開局；開局前 18 歲與適量飲酒提醒。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §3.1、§12.1、§12.2、§14、§0.11（roleMode）
- `docs/UI規範/命運酒館_UI設計規範_客製版.md`
- `docs/UI示意/`（畫面示意截圖與 HTML，見其 README）（Phone-Join、Phone-Lobby、Phone-Host、Phone-Age、Phone-Pick、Phone-Role 畫板）

## 輸入輸出合約
送 `C2S_JOIN_ROOM`、`C2S_PICK_ROLE`、`C2S_HOST_UPDATE_LOBBY`、`C2S_HOST_START_GAME`；顯示 `PublicView.lobby`。開局按鈕可否按、原因文字都來自伺服器欄位。

## 做法限制
- 資料只來自 `S2C_VIEW`、`S2C_DECISION_REQUEST`；開發時用 `packages/protocol/fixtures/`（P1-38）。
- 手機最小字 14 px、熱區 44 px、4 px 網格（UI 規範）。
- 截圖：390×844 與 360×800 各一張附 PR；Playwright 截圖基準由人類核准後提交。
- sessionToken 存 localStorage；重新整理自動帶 token 重連。
- 房主轉讓入口放大廳。
- `stateVersion`：只丟棄小於目前版本的 `S2C_VIEW`，每次 Socket 連線時重新起算（規格書 §4.1）。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 PIN 錯誤顯示伺服器回的錯誤文字。
- [ ] A2 PICK 模式：已被選的角色顯示停用＋「已被選」。
- [ ] A3 開局條件不足時按鈕停用並顯示原因（去飽和＋原因文字）。
- [ ] A4 18 歲提醒需按「我已滿 18 歲」才能進入；無酒精模式文案不同。
- [ ] A5 重新整理後回到大廳原座位。
- [ ] A6 元件中無寫死中文（字串全來自 ui-tokens）。
- [ ] A7 房主可勾選停用小遊戲（P1-40 合約），少於 2 種可用時無法儲存並顯示原因。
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
- 遊戲中畫面
- 戰績（P2-18）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
