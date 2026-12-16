# 任務卡

每張任務卡一個檔案：`<階段>-<編號>-<簡稱>.md`，例如 `P1-07-dice-window.md`。
格式見 `../agent/01_開發流程.md` §4；待辦總表見 `../agent/05_任務拆解.md`。

開啟包已完成的任務：

| 編號 | 內容 | 狀態 |
| --- | --- | --- |
| P0-01 | monorepo：pnpm、Turborepo、TypeScript strict、ESLint、Prettier、Vitest | 完成 |
| P0-02 | CLAUDE.md、docs（規則、規格書、agent 文件） | 完成 |
| P0-03 | CI：typecheck、lint、test、依賴方向、受保護路徑 | 完成 |
| P0-04 | 空殼套件與 `pnpm dev`：伺服器、大螢幕、手機可連線 | 完成 |

開啟包第二版另外完成：Claude Code hooks 與自訂指令、Playwright 端對端與截圖測試（原 P2-15 的骨架）、CI 格式檢查與弱點掃描、Dependabot。

開啟包第三版（2026-12-16）：文件同步到規格書 v2.8（agent 文件、modules 重新產生、需求說明含 RES-14 與新版 NFR-08、LOB-02／LOB-04 角色分配）；新增 `docs/UI規範/`（UI 設計規範與參考圖）；`ui-tokens` 色彩與字型改為規格書 §11.6 的值，大螢幕與手機骨架跟著換色。

開啟包第四版（2026-12-16，使用者要求「除了美術其他幫我補」的第一階段）：

| 編號 | 內容 | 狀態 |
| --- | --- | --- |
| P1-01 | protocol 合約（全部指令、投影、決策格式） | 完成，待人類審查凍結 |
| P1-02 | catalog schema、GameState 型別 | 完成，待人類審查凍結 |
| P1-03 | `tools/catalog-import`：從設計文件抽卡牌原文 | 完成 |
| P1-04～P1-16、P1-17～30、P1-31、P1-33、P1-35 | 規則引擎全部（卡牌效果改用 TS 處理器，見 `實作筆記.md` §2） | 完成 |
| P1-32 | §15.2 情境測試 | 部分（見 `實作筆記.md` §3） |
| P1-34 | 狀態遷移框架 | 未做（目前只有 schemaVersion 3） |

字型：霞鶩文楷 TC 與 Cinzel（OFL）以 `@fontsource` 套件打包進大螢幕與手機。

下一步（第二階段）：P2-01～P2-19 伺服器、手機、大螢幕簡易版面。
