// 開源字型（OFL）：霞鶩文楷 TC 為主、Cinzel 用於數字（規格書 §11.6）；隨程式打包，離線也能用
import '@fontsource/lxgw-wenkai-tc/400.css';
import '@fontsource/lxgw-wenkai-tc/700.css';
import '@fontsource/cinzel/400.css';
import '@fontsource/cinzel/700.css';
import Phaser from 'phaser';
import { colors } from '@tavern/ui-tokens';
import { connectScreen } from './connection.ts';
import { LobbyScene } from './scenes/lobby-scene.ts';

const socket = connectScreen();

// 以 1920×1080 設計，依螢幕等比縮放（規格書 §11.6）
new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: 1920,
  height: 1080,
  backgroundColor: colors.stage,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [new LobbyScene(socket)],
});
