import Phaser from 'phaser';

/**
 * 回報用的大螢幕截圖：畫完下一格就把畫布縮到 1280×720。
 * 不用 renderer.snapshot()：原尺寸有美術時約 296 萬字元，超過合約上限 280 萬；
 * 它還要先編碼整張再載回來，慢的電腦趕不上伺服器的 3 秒等待。
 */
export function reportShot(game: Phaser.Game, done: (png: string) => void): void {
  game.renderer.once(Phaser.Renderer.Events.POST_RENDER, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    canvas.getContext('2d')?.drawImage(game.canvas, 0, 0, canvas.width, canvas.height);
    done(canvas.toDataURL('image/png'));
  });
}
