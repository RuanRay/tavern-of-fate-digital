import { fileURLToPath } from 'node:url';
import { resolveDataDir } from './storage/data-dir.ts';
import { lanCandidates } from './lan.ts';
import { startGameServer } from './server.ts';
import { testModeOptions } from './test-mode/index.ts';

const lan = lanCandidates();
const isDev = process.env['NODE_ENV'] !== 'production';
const port = Number(process.env['PORT'] ?? 3000);
const dataDir = resolveDataDir();

const fromHere = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const server = await startGameServer({
  lanCandidates: lan,
  port,
  dataDir,
  allowCors: isDev,
  ...(isDev ? { mobilePort: 5174 } : {}),
  ...testModeOptions(process.env),
  // 端對端測試（TAVERN_E2E=1）才允許固定 screenKey
  ...(process.env['TAVERN_E2E'] === '1' && process.env['SCREEN_KEY']
    ? { screenKey: process.env['SCREEN_KEY'] }
    : {}),
  staticMounts: isDev
    ? []
    : [
        { prefix: '/screen/', dir: fromHere('../../screen-client/dist') },
        { prefix: '/', dir: fromHere('../../mobile-controller/dist') },
      ],
});

const screenPort = isDev ? 5173 : server.port;
const mobilePort = isDev ? 5174 : server.port;

console.log(`\n命運酒館伺服器已啟動（埠 ${server.port}，資料目錄 ${dataDir}）`);
console.log(`房間 PIN：${server.room.pin}`);
console.log(`大螢幕（在這台電腦用瀏覽器全螢幕開啟）：`);
console.log(`  http://localhost:${screenPort}/screen/?key=${server.screenKey}`);
console.log(`手機（同一個 Wi-Fi）：`);
if (lan.length === 0) console.log('  找不到區網 IP，請確認已連上 Wi-Fi');
for (const a of lan)
  console.log(
    `  http://${a.address}:${mobilePort}/   （${a.interfaceName}${a.recommended ? '，推薦' : ''}）`,
  );
if (server.portNote) console.log(`注意：${server.portNote}`);
const { selfCheck } = await server.lanReady;
if (!selfCheck.ok) console.log(`連線自我檢查失敗：${selfCheck.reason ?? ''}`);
