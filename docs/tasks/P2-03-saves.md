# P2-03 存檔、快照、還原、RESUME_LOBBY

- **模組**：game-server
- **依賴**：P2-02、P2-16（先做 storage 介面）
- **需求編號**：RES-01（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
每個動作寫入動作紀錄、每回合存快照；伺服器重啟後房主可選擇接續。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §13.1、§13.7、§5.2
- `docs/agent/modules/game-server.md`

## 輸入輸出合約
經 storage 模組寫 `<資料目錄>/saves/<gameId>/{meta.json,snapshot.json,actions.jsonl}`；`meta.json` 帶 `appVersion`、`engineVersion`、`saveFormatVersion`。啟動時若有未結束的存檔 → 大廳狀態 `RESUME_LOBBY`，房主送 `C2S_HOST_RESUME_SAVE` 或 `C2S_HOST_DISCARD_RESUME`。

## 做法限制
- 寫檔採「寫暫存檔再 rename」，避免斷電損毀。
- 還原＝讀快照＋重播快照後的動作；同一 engineVersion 才重播。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 跑 30 個動作後殺掉伺服器重啟 → 還原後狀態雜湊與殺掉前相同。
- [ ] A2 存檔時正處於決策請求 → 還原後同一決策仍在、選項相同（SC-15 的伺服器版）。
- [ ] A3 寫入一半中斷（模擬 rename 前崩潰）→ 讀到上一份完整快照，不崩潰。
- [ ] A4 `RESUME_LOBBY` 時玩家以原 sessionToken 重連可回到原座位。
- [ ] A5 存檔中不含 sessionToken 與座位 PIN 明文（PIN 存雜湊）。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- `apps/game-server/src/**`
- `apps/game-server/test/**`

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
無

## 不在範圍內
- 存檔管理畫面（P2-18）
- 舊版存檔遷移（P2-24）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
