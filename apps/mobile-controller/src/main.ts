// 開源字型（OFL）：霞鶩文楷 TC 為主、Cinzel 用於數字（規格書 §11.6）；隨程式打包，離線也能用
import '@fontsource/lxgw-wenkai-tc/400.css';
import '@fontsource/lxgw-wenkai-tc/700.css';
import '@fontsource/cinzel/400.css';
import '@fontsource/cinzel/700.css';
import { createApp } from 'vue';
import App from './App.vue';
import { installSound } from './sound.ts';
import './style.css';

installSound();
createApp(App).mount('#app');
