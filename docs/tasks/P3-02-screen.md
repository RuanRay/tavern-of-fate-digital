# P3-02 大螢幕：演出腳本播放器與 SCRIPT_ACK

- **模組**：screen-client
- **依賴**：P2-14、P2-27
- **需求編號**：SCR-03（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
大螢幕依 `S2C_EXECUTE_SCRIPT` 依序播放 VisualAction，播完送 `C2S_SCRIPT_ACK`；新 `S2C_VIEW` 到達時以最終狀態為準。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §11
- `docs/UI規範/命運酒館_UI設計規範_客製版.md`
- Design 畫布（大螢幕、手機各畫面示意）：https://claude.ai/artifact/HRmWsRD2vwMhna5VgnNfFo
- CLAUDE.md §5 Phaser 4 注意事項

## 輸入輸出合約
只讀公開投影與演出腳本。

## 做法限制
- 素材未到位時用 `placeholders` 模組的佔位。
- 每個場景變更附 1920×1080 截圖。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 每種 VisualAction 都有播放函式（測試逐一列舉）。
- [ ] A2 跳過演出旗標下立即呈現最終畫面。
- [ ] A3 播放中收到新腳本時排隊，不重疊。
- [ ] A4 播放錯誤不讓場景崩潰，直接送 ACK。
- [ ] 截圖 1920×1080 附 PR。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
pnpm e2e
```

## 允許修改的檔案
- `apps/screen-client/src/**`
- `apps/screen-client/test/**`
- `e2e/tests/**`

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
無

## 不在範圍內
- 3D 擲骰與 2.5D 棋盤（第二階段加分項）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
