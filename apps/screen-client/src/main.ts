// 開源字型（OFL）：霞鶩文楷 TC 為主、Cinzel 用於數字（規格書 §11.6）；隨程式打包，離線也能用
import '@fontsource/lxgw-wenkai-tc/400.css';
import '@fontsource/lxgw-wenkai-tc/700.css';
import '@fontsource/cinzel/400.css';
import '@fontsource/cinzel/700.css';
import Phaser from 'phaser';
import { colors, fonts, screenLayout } from '@tavern/ui-tokens';
import { ScreenScene } from './scenes/screen-scene.ts';
import { openViewSource } from './view-source.ts';

const source = openViewSource();

// Phaser 的文字畫在 canvas 上：先等字型載入，否則第一次會用後備字型排版
await Promise.all(
  [fonts.body, fonts.screenNumber].flatMap((f) => [
    document.fonts.load(`400 32px ${f}`, '命運酒館0123'),
    document.fonts.load(`700 32px ${f}`, '命運酒館0123'),
  ]),
).catch(() => undefined);

// 圖檔不進版控：讀不到清單就代表沒有圖，一張都不嘗試載入
const hasArt = await fetch('assets/manifest.json')
  .then((r) => r.json())
  .then(
    () => true,
    () => false,
  );

// 以 1920×1080 設計，依螢幕等比縮放（規格書 §11.3）
new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: screenLayout.width,
  height: screenLayout.height,
  backgroundColor: colors.stage,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  // 多重取樣在沒有顯示卡的電腦上佔一格時間的三分之一；曲線與斜線都畫成貼圖（ornament.ts 的 baked、dot），邊緣不靠它
  render: { antialiasGL: false },
  scene: [new ScreenScene(source, hasArt)],
});
