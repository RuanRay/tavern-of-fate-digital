import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server as NetServer } from 'node:net';
import type { NetworkInterfaceInfo } from 'node:os';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerInfo, ServerToClientEvents } from '@tavern/protocol';
import { lanCandidates } from '../src/lan.ts';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const v4 = (address: string) =>
  ({
    address,
    family: 'IPv4',
    internal: false,
    netmask: '255.255.255.0',
    mac: '',
    cidr: null,
  }) as NetworkInterfaceInfo;

let server: GameServer | null = null;
const blockers: NetServer[] = [];
const clients: Client[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  for (const b of blockers.splice(0)) b.close();
});

/** 連上後等到帶有自我檢查結果的 S2C_SERVER_INFO */
async function infoWithLan(s: GameServer): Promise<ServerInfo> {
  const c: Client = connect(`http://127.0.0.1:${s.port}`, {
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(c);
  return new Promise((resolve) =>
    c.on('S2C_SERVER_INFO', (info) => {
      if (info.lan) resolve(info);
    }),
  );
}

describe('P2-06 大廳連線自我檢查', () => {
  it('A1 多網卡時列出全部候選並標示推薦（私有網段優先、排除虛擬網卡）', () => {
    const result = lanCandidates({
      lo: [{ ...v4('127.0.0.1'), internal: true }],
      Ethernet: [v4('100.72.1.5')],
      'Wi-Fi': [v4('192.168.1.23')],
      'Wi-Fi 2': [v4('10.0.0.8'), v4('172.20.3.4')],
      docker0: [v4('172.17.0.1')],
      'vEthernet (WSL)': [v4('172.20.0.1')],
      tailscale0: [v4('100.100.1.1')],
    });
    expect(result).toEqual([
      { interfaceName: 'Wi-Fi', address: '192.168.1.23', recommended: true },
      { interfaceName: 'Wi-Fi 2', address: '10.0.0.8', recommended: true },
      { interfaceName: 'Wi-Fi 2', address: '172.20.3.4', recommended: true },
      { interfaceName: 'Ethernet', address: '100.72.1.5', recommended: false },
    ]);
  });

  it('A2 連接埠被占用時自動改用下一個可用埠，並說明原因', async () => {
    const blocker = createServer();
    blockers.push(blocker);
    await new Promise<void>((r) => blocker.listen(0, '127.0.0.1', r));
    const taken = (blocker.address() as AddressInfo).port;
    server = await startGameServer({ port: taken, host: '127.0.0.1', lanCandidates: [] });
    expect(server.port).toBeGreaterThan(taken);
    expect(server.portNote).toBe(`連接埠 ${taken} 已被其他程式占用，已自動改用 ${server.port}`);

    // 沒有可用埠時，錯誤訊息說明並建議改埠
    await expect(
      startGameServer({ port: taken, host: '127.0.0.1', portRetries: 0, lanCandidates: [] }),
    ).rejects.toThrow(
      `連接埠 ${taken}～${taken} 都被占用，請關閉占用的程式，或以 PORT=<其他埠> 重新啟動`,
    );
  });

  it('A3 自我連線失敗時 S2C_SERVER_INFO 帶失敗原因字串（繁中）', async () => {
    // 伺服器只聽 127.0.0.1：從 127.0.0.2 連回來會被拒絕，模擬防火牆或 AP 隔離
    const bad = { interfaceName: 'Wi-Fi', address: '127.0.0.2', recommended: true };
    server = await startGameServer({ port: 0, host: '127.0.0.1', lanCandidates: [bad] });
    const info = await infoWithLan(server);
    expect(info.lan?.selfCheck.ok).toBe(false);
    expect(info.lan?.selfCheck.reason).toContain('無法從區網 IP（127.0.0.2）連回伺服器');
    expect(info.lan?.selfCheck.reason).toContain('AP 隔離');
    expect(info.lan?.candidates).toEqual([bad]);
    await server.close();

    // 可連回自己時通過，不帶原因
    const good = { interfaceName: 'Wi-Fi', address: '127.0.0.1', recommended: true };
    server = await startGameServer({ port: 0, host: '127.0.0.1', lanCandidates: [good] });
    expect((await infoWithLan(server)).lan).toEqual({
      port: server.port,
      candidates: [good],
      selfCheck: { ok: true },
    });
    await server.close();

    // 沒有任何網卡
    server = await startGameServer({ port: 0, host: '127.0.0.1', lanCandidates: [] });
    expect((await server.lanReady).selfCheck).toEqual({
      ok: false,
      reason: '找不到區網 IP，請確認電腦已連上 Wi-Fi',
    });
  });
});
