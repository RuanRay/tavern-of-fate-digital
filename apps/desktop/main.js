// Electron 進入點：game-server 是 TypeScript 原始碼，先掛上 tsx 再載入
import { register } from 'tsx/esm/api';

register();
await import('./src/main.ts');
