import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';

// --host：讓同一個 Wi-Fi 的手機可以連到開發伺服器
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: {
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
});
