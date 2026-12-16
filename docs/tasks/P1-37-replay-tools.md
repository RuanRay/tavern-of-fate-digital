# P1-37 模擬器補齊：重播、失敗檔、雜湊、每晚報告

- **模組**：simulator
- **依賴**：無
- **需求編號**：DEV-01、DEV-02、NFR-02（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
讓模擬器符合 04 §4～5：失敗可重播、可證明確定性、輸出勝利比例。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §5.2、§15.3、§15.4 第 6 點
- `docs/agent/04_驗證與測試規範.md` §4、§5
- `tools/simulator/src/main.ts`

## 輸入輸出合約
CLI：`pnpm sim --per N --seed S [--out dir]`、`pnpm sim --replay <file.json|報告資料夾>`、`pnpm sim --hash --per N`（輸出每局最終狀態 SHA-256 清單）。失敗檔格式：`{ engineVersion, seed, players, actions: EngineAction[], error }`。

## 做法限制
- 重播用 `createGame` 加依序 `applyAction`，不得重新擲亂數。
- 雜湊對 `JSON.stringify` 做 SHA-256（`node:crypto`）。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 有錯誤時寫出 `failure-<seed>.json`，且 `--replay` 該檔可在同一步重現同一錯誤。
- [ ] A2 確定性測試：隨機 100 局，重播後最終雜湊與原本相同。
- [ ] A3 中途往返測試：每局隨機選一步做 `JSON.parse(JSON.stringify(state))` 後繼續，結果雜湊與不中斷相同。
- [ ] A4 輸出勝利條件比例、平均行動數、平均毫秒；`--json` 時輸出機器可讀格式。
- [ ] A5 新增 `.github/workflows/nightly.yml`：每晚各 2,500 局，產出物上傳（此檔受保護，需人類核准）。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- `tools/simulator/**`
- .github/workflows/nightly.yml（新增）

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
`.github/workflows/nightly.yml`（新增，需人類核准）

## 不在範圍內
- 讀一鍵回報資料夾的完整格式（P2-23 再擴充）
- 改引擎

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
