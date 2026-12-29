/** 任務 P4-02：安裝檔打包（規格書 §16.3） */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundle } from '../build.mjs';

// 打包整個伺服器在慢的機器上超過預設的 5 秒
describe('P4-02 安裝檔', { timeout: 60_000 }, () => {
  it('A1 主程序打成單一檔案，執行時只需要 Node 內建模組與 Electron', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavern-bundle-'));
    const { metafile } = await bundle(join(dir, 'main.mjs'));
    rmSync(dir, { recursive: true, force: true });
    const external = Object.values(metafile.outputs)
      .flatMap((o) => o.imports)
      .filter((i) => i.external)
      .map((i) => i.path);
    // ws 的兩個加速模組是選用的，沒裝時走純 JS
    const optional = ['electron', 'bufferutil', 'utf-8-validate'];
    expect(external.filter((p) => !isBuiltin(p) && !optional.includes(p))).toEqual([]);
  });

  it('A2 倉庫中沒有任何憑證檔', () => {
    const root = fileURLToPath(new URL('../../..', import.meta.url));
    const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n');
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => /\.(pfx|p12|pem|key|cer|crt|p8|mobileprovision)$/i.test(f))).toEqual(
      [],
    );
  });
});
