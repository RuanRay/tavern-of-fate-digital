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

下一步：P1-01（protocol 合約）、P1-02（catalog schema 與 GameState 型別），兩者都需人類審查後凍結。
