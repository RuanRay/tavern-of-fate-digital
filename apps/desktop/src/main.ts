/** Electron 主程序。不可在最上層 await whenReady：ready 要等主模組載入完才會發出 */
import { app, BrowserWindow, dialog } from 'electron';
import { closeBeforeQuit, startDesktopServer, WINDOW_OPTIONS } from './app.ts';

async function start(): Promise<void> {
  await app.whenReady();
  const { server, screenUrl } = await startDesktopServer(app.getPath('userData'));
  closeBeforeQuit(app, server.close);
  const window = new BrowserWindow(WINDOW_OPTIONS);
  // 只顯示自己的大螢幕頁面：不開新視窗、不跳到別的網址
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  await window.loadURL(screenUrl);
}

// 兩個實例會搶同一個資料目錄
if (app.requestSingleInstanceLock()) {
  // macOS 預設關窗不結束；這個程式只有大螢幕一個視窗
  app.on('window-all-closed', () => app.quit());
  app.on('second-instance', () => BrowserWindow.getAllWindows()[0]?.focus());
  start().catch((e: unknown) => {
    dialog.showErrorBox(app.name, e instanceof Error ? e.message : String(e));
    app.quit();
  });
} else app.quit();
