import { createReadStream, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
};

export interface StaticMount {
  /** 網址前綴，例如 '/screen/' 或 '/' */
  prefix: string;
  /** 已建置的前端資料夾（vite build 的 dist） */
  dir: string;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** 正式執行時由伺服器提供兩個前端頁面（同源，規格書 §16.3）。開發時改由 Vite 提供。 */
export function serveStatic(
  mounts: StaticMount[],
  req: IncomingMessage,
  res: ServerResponse,
): boolean {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  const mount = mounts
    .filter((m) => pathname.startsWith(m.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
  if (!mount) return false;

  const root = resolve(mount.dir);
  const relative = normalize(pathname.slice(mount.prefix.length));
  let file = resolve(join(root, relative));
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end();
    return true;
  }
  if (!isFile(file)) file = join(root, 'index.html'); // 單頁應用
  if (!isFile(file)) return false;

  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
  return true;
}
