# 命運酒館：數位版

3～6 人同一客廳的派對桌遊：電腦接電視當大螢幕（Phaser 4），每人用手機瀏覽器當控制器（Vue 3），一台 Node.js 權威伺服器（Socket.IO）負責全部規則。

- 規則唯一來源：`docs/rules/命運酒館_設計文件_最終版_修訂1.docx`
- 技術規格：`docs/spec/命運酒館_數位化技術規格書_v2.4.md`
- AI agent 開發規範：根目錄 `CLAUDE.md` 與 `docs/agent/`
- 任務卡：`docs/tasks/`

## 需求

- Node.js 22.12 以上（`.nvmrc`）
- pnpm 10（`corepack enable` 後會依 `packageManager` 自動使用正確版本）

## 開始

```bash
pnpm install
pnpm dev
```

終端機會印出兩個網址：

- **大螢幕**：`http://localhost:5173/screen/?key=…`，在這台電腦用瀏覽器全螢幕開啟。
- **手機**：`http://<區網IP>:5174/`，手機連同一個 Wi-Fi 後開啟。

開發時 Vite 提供頁面，Socket.IO 連線經 Vite 轉給 game-server（埠 3000）。

## 正式執行（不打包）

```bash
pnpm build
NODE_ENV=production pnpm --filter @tavern/game-server start
```

伺服器在同一個埠（預設 3000）同時提供大螢幕 `/screen/` 與手機 `/`。資料（存檔、戰績）寫在 `data/`，可用環境變數 `DATA_DIR` 改位置（規格書 §13.7）。

## 檢查

```bash
pnpm check   # typecheck + lint + test + 依賴方向
```

## 結構

```
apps/
  game-server/        權威伺服器（Socket.IO、權限、存檔）
  screen-client/      大螢幕（Phaser 4）
  mobile-controller/  手機（Vue 3 + Tailwind）
packages/
  protocol/           通訊合約（P1-01 完成後凍結）
  catalog/            卡表與棋盤資料
  game-rules/         規則引擎（純函式 reducer）
  ui-tokens/          色彩與介面文字
docs/                 規則、規格書、agent 文件、任務卡
```

## 開啟包已內建的防護

| 防護 | 位置 |
| --- | --- |
| TypeScript strict（含 `noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`） | `tsconfig.base.json` |
| 禁止 `any`、`@ts-ignore`、以註解停用 lint、`.only`／`.skip` | `eslint.config.js` |
| 規則引擎禁止 `Math.random`、`Date`、計時器、`async`／Promise、I/O | `eslint.config.js` |
| 套件依賴方向（客戶端不得引用規則引擎） | `.dependency-cruiser.cjs` |
| 受保護檔案需 `contract-change` 標籤 | `scripts/check-protected-paths.mjs`、CI |
| 版本鎖定（不加 `^`、`~`） | 各 `package.json` |
