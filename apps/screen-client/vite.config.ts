import { defineConfig } from 'vite';

// 開發時 Vite 提供頁面、Socket.IO 轉給 game-server（埠 3000）
export default defineConfig({
  base: '/screen/',
  server: {
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
});
