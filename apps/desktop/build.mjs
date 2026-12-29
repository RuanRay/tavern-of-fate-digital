// 安裝版不帶 node_modules：主程序、game-server 與相依套件打成一個檔案
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

export const bundle = (outfile) =>
  build({
    entryPoints: [fileURLToPath(new URL('src/main.ts', import.meta.url))],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: ['electron'],
    // 相依套件有 CommonJS（socket.io），ESM 輸出需要自備 require
    banner: {
      js: "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);",
    },
    metafile: true,
    logLevel: 'warning',
  });

if (process.argv[1] === fileURLToPath(import.meta.url))
  await bundle(fileURLToPath(new URL('dist/app/main.mjs', import.meta.url)));
