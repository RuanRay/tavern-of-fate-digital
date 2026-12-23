import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { io as connect, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { Storage, type SaveMeta } from '../src/storage/index.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type SaveList = Parameters<ServerToClientEvents['S2C_SAVE_LIST']>[0];

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
const dirs: string[] = [];
const clients: Client[] = [];
let server: GameServer | null = null;
let seq = 0;
const mid = () => `store-${String(++seq).padStart(6, '0')}`;

function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'tavern-storage-'));
  dirs.push(d);
  return d;
}

const meta = (gameId: string, updatedAt: number): SaveMeta => ({
  gameId,
  createdAt: updatedAt - DAY,
  updatedAt,
  status: 'IN_PROGRESS',
  players: [{ nickname: '阿明', roleId: 'TEMPLAR' }],
  round: 3,
  appVersion: '0.0.0',
  engineVersion: '1.0.0',
  saveFormatVersion: 1,
  seats: [],
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function seat(nickname: string): Promise<Client> {
  if (!server) throw new Error('伺服器未啟動');
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(c);
  await new Promise((r) => c.on('connect', () => r(null)));
  await c.emitWithAck('C2S_JOIN_ROOM', {
    clientMsgId: mid(),
    payload: { roomPin: '1234', nickname, seatPin: '0000' },
  });
  return c;
}

describe('P2-16 storage 模組', () => {
  it('A1 預設保留 90 天：91 天前的存檔在啟動清理時刪除，89 天的保留', async () => {
    const dir = tempDir();
    const st = new Storage(dir);
    expect(st.retention()).toBe(90);
    st.writeSnapshot(meta('old-91', NOW - 91 * DAY), { x: 1 });
    st.writeSnapshot(meta('keep-89', NOW - 89 * DAY), { x: 2 });
    // 啟動清理：伺服器啟動時以 now 執行
    server = await startGameServer({ port: 0, host: '127.0.0.1', dataDir: dir, now: () => NOW });
    expect(st.listSaves().map((s) => s.saveId)).toEqual(['keep-89']);
    expect(st.readSave('keep-89')?.snapshot).toEqual({ x: 2 });
  });

  it('A2 保留設「永久」→ 不刪', () => {
    const st = new Storage(tempDir());
    st.writeSnapshot(meta('ancient', NOW - 3650 * DAY), {});
    st.setRetention(null);
    expect(st.retention()).toBeNull();
    expect(st.cleanup(NOW)).toEqual([]);
    expect(st.listSaves()).toHaveLength(1);
    // 改回 30 天後才會清
    st.setRetention(30);
    expect(st.cleanup(NOW)).toEqual(['ancient']);
  });

  it('A3 刪除進行中的存檔 → 拒絕', async () => {
    const dir = tempDir();
    server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', dataDir: dir });
    const host = await seat('房主');
    await seat('小華');
    await seat('阿明');
    await host.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
    const g = server.room.game;
    if (!g) throw new Error('沒有開局');
    const st = server.storage;
    st?.writeSnapshot(meta(g.state.gameId, NOW), g.state);
    st?.writeSnapshot(meta('done-1', NOW), {});

    const r = await host.emitWithAck('C2S_HOST_DELETE_SAVE', {
      clientMsgId: mid(),
      payload: { saveIds: [g.state.gameId, 'done-1'] },
    });
    expect(r).toMatchObject({ ok: false, code: 'INVALID', message: '進行中的存檔不能刪除' });
    expect(st?.listSaves()).toHaveLength(2); // 整批拒絕，另一筆也沒刪

    const list = new Promise<SaveList>((res) => host.once('S2C_SAVE_LIST', res));
    const ok = await host.emitWithAck('C2S_HOST_DELETE_SAVE', {
      clientMsgId: mid(),
      payload: { saveIds: ['done-1'] },
    });
    expect(ok).toMatchObject({ ok: true });
    expect((await list).saves.map((s) => s.saveId)).toEqual([g.state.gameId]);
    // 清單要標出進行中的那一局，手機才能停用刪除鈕；回合數供清單顯示（§13.7）
    expect((await list).saves[0]).toMatchObject({ active: true, round: 3 });
    expect(st?.listSaves()[0]).toMatchObject({ active: false });

    // 存檔 ID 來自網路：路徑穿越的 ID 一律拒絕
    expect(st?.deleteSaves(['../settings'], null)).toBe('存檔 ID 不正確');
  });

  it('A4 非房主列出或刪除 → FORBIDDEN；房主列出收到 S2C_SAVE_LIST', async () => {
    server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      roomPin: '1234',
      dataDir: tempDir(),
    });
    const host = await seat('房主');
    const guest = await seat('客人');
    for (const [event, payload] of [
      ['C2S_HOST_LIST_SAVES', {}],
      ['C2S_HOST_DELETE_SAVE', { saveIds: ['x'] }],
      ['C2S_HOST_SET_RETENTION', { days: 30 }],
    ] as const) {
      const r = await guest.timeout(2000).emitWithAck(
        event as 'C2S_HOST_LIST_SAVES',
        { clientMsgId: mid(), payload } as {
          clientMsgId: string;
          payload: Record<string, never>;
        },
      );
      expect(r, event).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    }
    const list = new Promise<SaveList>((res) => host.once('S2C_SAVE_LIST', res));
    await host.emitWithAck('C2S_HOST_SET_RETENTION', {
      clientMsgId: mid(),
      payload: { days: 180 },
    });
    expect(await list).toEqual({ saves: [], retentionDays: 180 });
  });

  it('A5 apps/game-server/src 除 storage 外不含 node:fs', () => {
    const src = fileURLToPath(new URL('../src', import.meta.url));
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((n) => {
        const p = join(d, n);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    const offenders = walk(src)
      .filter((f) => !relative(src, f).startsWith(`storage${sep}`))
      .filter((f) => /['"](node:)?fs(\/promises)?['"]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
