# P2-19 換手機接上戰績：轉移碼、戰績 PIN、合併（伺服器）

- **模組**：game-server
- **依賴**：P2-17
- **需求編號**：RES-12（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
玩家換手機時自由選擇是否接上原戰績：舊手機產生轉移碼，或用戰績 PIN；可合併兩份。手機畫面由 P2-19M 做。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §13.7、§3.1

## 輸入輸出合約
`C2S_CREATE_PROFILE_TRANSFER`→`S2C_PROFILE_TRANSFER_CODE`；`C2S_LIST_PROFILES`→`S2C_PROFILE_LIST`；`C2S_LINK_PROFILE`→`S2C_PROFILE_LINKED`；`C2S_SET_PROFILE_PIN`；`C2S_HOST_RESET_PROFILE_PIN`。

## 做法限制
- 轉移碼一次性、10 分鐘有效；PIN 錯 5 次鎖定。
- 合併時戰績相加、不重複計同一局。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 轉移碼接上後新 profileId 看到舊戰績。
- [ ] A2 PIN 接上同上；錯誤 5 次鎖定。
- [ ] A3 合併：同一 gameId 的戰績只算一次。
- [ ] A4 不接上 → 新手機戰績為空，舊資料不受影響。
- [ ] A5 房主重設他人 PIN 需在房內且非遊戲中。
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
- 手機畫面（P2-19M）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
