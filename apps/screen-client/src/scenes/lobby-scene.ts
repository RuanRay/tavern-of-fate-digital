import Phaser from 'phaser';
import { colors, strings } from '@tavern/ui-tokens';
import type { ScreenSocket } from '../connection.ts';

/** 大廳場景（骨架）：顯示標題與連線狀態。完整版面見規格書 §11.3。 */
export class LobbyScene extends Phaser.Scene {
  constructor(private readonly socket: ScreenSocket) {
    super('lobby');
  }

  create(): void {
    const { width, height } = this.scale;
    this.add
      .text(width / 2, height / 2 - 80, strings.gameTitle, {
        fontFamily: '"Noto Serif TC", "Microsoft JhengHei", serif',
        fontSize: '120px',
        color: colors.gold,
      })
      .setOrigin(0.5);

    const status = this.add
      .text(width / 2, height / 2 + 80, strings.connecting, {
        fontFamily: '"Noto Sans TC", "Microsoft JhengHei", sans-serif',
        fontSize: '48px',
        color: colors.parchment,
      })
      .setOrigin(0.5);

    // data-connection 供端對端測試判斷（Phaser 畫在 canvas 上，無法讀文字）
    const mark = (state: 'connected' | 'error' | 'disconnected') =>
      (document.body.dataset['connection'] = state);
    this.socket.on('S2C_SERVER_INFO', () => {
      status.setText(`${strings.connected}｜${strings.screenWaiting}`);
      mark('connected');
    });
    this.socket.on('connect_error', (err) => {
      status.setText(`${strings.disconnected}（${err.message}）`);
      mark('error');
    });
    this.socket.on('disconnect', () => {
      status.setText(strings.disconnected);
      mark('disconnected');
    });
  }
}
