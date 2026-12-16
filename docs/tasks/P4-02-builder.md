# P4-02 安裝檔：Windows .exe、macOS .dmg、簽章與公證

- **模組**：apps/desktop
- **依賴**：P4-01
- **需求編號**：—（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
electron-builder 產出安裝檔；簽章憑證由人類提供（不得放進倉庫）。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §16.3

## 輸入輸出合約
CI 產出物上傳。

## 做法限制
- 憑證只用 CI secrets，絕不寫進檔案或日誌。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 乾淨的 Windows 與 macOS 能安裝並開局。
- [ ] A2 倉庫中沒有任何憑證檔。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- `apps/desktop/**`
- .github/workflows/release.yml（新增，需人類核准）

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
`.github/workflows/release.yml`

## 不在範圍內
- 本卡以外的一切

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
