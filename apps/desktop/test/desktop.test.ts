/** 任務 P4-01：桌面版啟動、資料目錄與結束（規格書 §16.3、§13.7） */
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeBeforeQuit, startDesktopServer, WINDOW_OPTIONS } from '../src/app.ts';

let userData: string;
beforeEach(() => void (userData = mkdtempSync(join(tmpdir(), 'tavern-desktop-'))));
afterEach(() => rmSync(userData, { recursive: true, force: true }));

const boot = () => startDesktopServer(userData, { port: 0, host: '127.0.0.1', lanCandidates: [] });

/** 用網址裡的密鑰當大螢幕連上 */
function openScreen(screenUrl: string) {
  const url = new URL(screenUrl);
  const socket = io(url.origin, {
    auth: { screenKey: url.searchParams.get('key') },
    transports: ['websocket'],
    reconnection: false,
    autoConnect: false,
  });
  const next = <T>(event: string) => new Promise<T>((resolve) => socket.once(event, resolve));
  return { socket, next };
}

describe('P4-01 桌面版', () => {
  it('A1 全螢幕視窗載入帶密鑰的大螢幕，連上後是大廳', async () => {
    const { server, screenUrl } = await boot();
    const { socket, next } = openScreen(screenUrl);
    const view = next<{ publicView: { phase: string } }>('S2C_VIEW');
    socket.connect();
    expect((await view).publicView.phase).toBe('LOBBY');
    expect(new URL(screenUrl).pathname).toBe('/screen/');
    expect(WINDOW_OPTIONS).toMatchObject({
      fullscreen: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    socket.close();
    await server.close();
  });

  it('A2 資料寫在 userData/data，不寫安裝目錄', async () => {
    const installDir = fileURLToPath(new URL('..', import.meta.url));
    const before = readdirSync(installDir);
    const { server } = await boot();
    await server.close();
    expect(existsSync(join(userData, 'data', 'tavern.db'))).toBe(true);
    expect(readdirSync(installDir)).toEqual(before);
  });

  it('A3 結束前伺服器收尾完成，設定保留到下次啟動', async () => {
    const first = await boot();
    const screen = openScreen(first.screenUrl);
    const connected = screen.next('S2C_AUDIO_SETTINGS');
    screen.socket.connect();
    await connected;
    await screen.socket.emitWithAck('C2S_HOST_SET_AUDIO', {
      clientMsgId: crypto.randomUUID(),
      payload: { muted: true },
    });
    screen.socket.close();

    type Listener = (e: { preventDefault(): void }) => void;
    let listener: Listener = () => undefined;
    let prevented = 0;
    const quit = () => listener({ preventDefault: () => void prevented++ });
    const exited = new Promise<void>((resolve) => {
      let calls = 0;
      const app = {
        on: (...args: ['before-quit', Listener]) => (listener = args[1]),
        // closeBeforeQuit 收尾後再呼叫一次 quit
        quit: () => {
          calls++;
          quit();
          if (calls === 1) resolve();
        },
      };
      closeBeforeQuit(app, first.server.close);
    });
    quit();
    quit(); // 收尾中又按一次結束：不會重複關閉
    await exited;
    expect(prevented).toBe(2);
    expect(first.server.http.listening).toBe(false);

    const second = await boot();
    const again = openScreen(second.screenUrl);
    const audio = again.next<{ muted: boolean }>('S2C_AUDIO_SETTINGS');
    again.socket.connect();
    expect((await audio).muted).toBe(true);
    again.socket.close();
    await second.server.close();
  });
});
