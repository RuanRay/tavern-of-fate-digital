import { afterEach, expect, it } from 'vitest';
import fc from 'fast-check';
import { io as connect, type Socket } from 'socket.io-client';
import {
  C2S_PAYLOADS,
  CommandResultSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: GameServer;
let client: Client;

/** 以原始事件名送出（測試用，繞過型別以便送任意事件與資料） */
function raw(event: string, msg: unknown) {
  return client
    .timeout(2000)
    .emitWithAck(
      event as 'C2S_HELLO',
      msg as { clientMsgId: string; payload: Record<string, never> },
    );
}

afterEach(async () => {
  client.close();
  await server.close();
});

it('P2-01 A6 每個 C2S 事件各送 200 筆隨機資料 → 不崩潰，回條都是合法 CommandResult', async () => {
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234' });
  client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
  });
  await new Promise((resolve) => client.on('connect', () => resolve(null)));
  // 先入座成為房主，讓亂資料能走過權限檢查、打到 payload 校驗與處理
  const joined = await raw('C2S_JOIN_ROOM', {
    clientMsgId: 'fuzz-join-0001',
    payload: { roomPin: '1234', nickname: '房主', seatPin: '0000' },
  });
  expect(joined).toMatchObject({ ok: true });

  // 一半是合法外殼包隨機 payload，一半整包隨機；固定種子以便重現
  const msgs = fc.sample(
    fc.oneof(
      fc.record({
        clientMsgId: fc.string({ minLength: 8, maxLength: 64 }),
        payload: fc.anything(),
      }),
      fc.anything(),
    ),
    { numRuns: 200, seed: 42 },
  );
  for (const event of Object.keys(C2S_PAYLOADS)) {
    const results = await Promise.all(msgs.map((m) => raw(event, m)));
    for (const r of results) {
      const parsed = CommandResultSchema.safeParse(r);
      expect(parsed.success, `${event} ${JSON.stringify(r)}`).toBe(true);
      if (parsed.success && !parsed.data.ok) {
        expect(['INVALID', 'FORBIDDEN'], event).toContain(parsed.data.code);
      }
    }
  }
  // 伺服器仍活著、座位沒被亂資料改動
  expect(await raw('C2S_HELLO', { clientMsgId: 'fuzz-hello-0001', payload: {} })).toMatchObject({
    ok: true,
  });
  expect(server.room.seats).toHaveLength(1);
  // 每種指令各 200 筆；CI 機器慢時會超過預設的 5 秒
}, 30_000);
