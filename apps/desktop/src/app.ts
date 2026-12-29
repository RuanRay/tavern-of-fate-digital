/** 桌面版的啟動與結束流程。不引用 Electron，沒有畫面的 CI 也能測 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lanCandidates } from '../../game-server/src/lan.ts';
import { startGameServer, type GameServerOptions } from '../../game-server/src/server.ts';

const dist = (app: string) => fileURLToPath(new URL(`../../${app}/dist/`, import.meta.url));

export const webMounts = (screenDir: string, mobileDir: string) => [
  { prefix: '/screen/', dir: screenDir },
  { prefix: '/', dir: mobileDir },
];

export const WINDOW_OPTIONS = {
  fullscreen: true,
  autoHideMenuBar: true,
  backgroundColor: '#000000',
  webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
};

/** 資料一律放 userData/data（§13.7），回傳的網址帶本次的大螢幕密鑰 */
export async function startDesktopServer(
  userData: string,
  overrides: Partial<GameServerOptions> = {},
) {
  const server = await startGameServer({
    port: 3000,
    dataDir: join(userData, 'data'),
    lanCandidates: lanCandidates(),
    strictLeaks: false,
    staticMounts: webMounts(dist('screen-client'), dist('mobile-controller')),
    ...overrides,
  });
  return { server, screenUrl: `http://localhost:${server.port}/screen/?key=${server.screenKey}` };
}

interface Quittable {
  on(event: 'before-quit', listener: (e: { preventDefault(): void }) => void): unknown;
  quit(): void;
}

/** 結束前先讓伺服器收尾（停計時器、關資料庫），完成後才真的離開 */
export function closeBeforeQuit(app: Quittable, close: () => Promise<void>): void {
  let state: 'running' | 'closing' | 'closed' = 'running';
  app.on('before-quit', (e) => {
    if (state === 'closed') return;
    e.preventDefault();
    if (state === 'closing') return;
    state = 'closing';
    void close().finally(() => {
      state = 'closed';
      app.quit();
    });
  });
}
