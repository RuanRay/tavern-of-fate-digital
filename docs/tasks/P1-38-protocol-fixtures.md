# P1-38 協定範例資料（fixtures）供前端平行開發

- **模組**：protocol（fixtures，不改 src）
- **依賴**：無
- **需求編號**：—（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
依 01 §5.4，每個 S2C 訊息與每種 `DecisionKind` 都要有範例 JSON，讓手機與大螢幕可以不開伺服器就開發畫面與截圖。範例必須由真引擎產生，不准手寫。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §4.3～§4.5
- `packages/protocol/src/views.ts`、`decision.ts`、`messages.ts`
- `packages/game-rules/src/projection.ts`

## 輸入輸出合約
輸出到 `packages/protocol/fixtures/*.json`；產生腳本 `tools/fixtures-gen/`（依賴 game-rules，與 simulator 同層）。檔名：`view-lobby.json`、`view-turn-start.json`、`view-game-over.json`、`private-p1.json`、`decision-<KIND>.json`（12 種）、`duel-*.json`。

## 做法限制
- 用固定種子跑機器人直到每種 `DecisionKind` 至少出現一次，把當下的投影存檔。
- 每份 fixture 必須通過 protocol 的 Zod schema（有 schema 的部分）與 `findLeaks`（以該玩家視角）。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 12 種 `DecisionKind` 各至少 1 份 fixture。
- [ ] A2 至少 5 份 `PublicView`：大廳、回合開始、對決中、斷片中、結算。
- [ ] A3 測試：全部 fixture 通過 schema 與外洩檢查。
- [ ] A4 `pnpm fixtures` 重新產生後內容不變（確定性）。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- tools/fixtures-gen/**（新增）
- packages/protocol/fixtures/**（新增）
- package.json（根目錄只加 `fixtures` 指令）
- pnpm-workspace.yaml（若需要）

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
無

## 不在範圍內
- 改 protocol 型別
- 手寫假資料

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
