import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { io as connect, type Socket } from 'socket.io-client';
import {
  C2S_PAYLOADS,
  CommandResultSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { PERMISSIONS } from '../src/permissions.ts';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type Welcome = Parameters<ServerToClientEvents['S2C_WELCOME']>[0];

const PIN = '1234';
let server: GameServer;
let clock = 0;
const clients: Client[] = [];
let msgSeq = 0;
const mid = () => `msg-${String(++msgSeq).padStart(6, '0')}`;

async function boot() {
  clock = 1_000_000;
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: PIN, now: () => clock });
}

async function open(auth: Record<string, string> = {}): Promise<Client> {
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    auth,
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(c);
  await new Promise((resolve) => c.on('connect', () => resolve(null)));
  return c;
}

/** 以原始事件名送出（測試用，繞過型別以便送任意事件與資料） */
function raw(c: Client, event: string, msg: unknown) {
  return c
    .timeout(2000)
    .emitWithAck(
      event as 'C2S_HELLO',
      msg as { clientMsgId: string; payload: Record<string, never> },
    );
}

async function join(c: Client, nickname: string, roomPin = PIN) {
  const welcome = new Promise<Welcome>((resolve) => c.once('S2C_WELCOME', resolve));
  const res = await c.emitWithAck('C2S_JOIN_ROOM', {
    clientMsgId: mid(),
    payload: { roomPin, nickname, seatPin: '0000' },
  });
  return { res, welcome };
}

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.close();
});

describe('P2-01 房間、PIN、token、權限、回條、去重', () => {
  it('A1 正確 PIN 加入 → S2C_WELCOME 帶 sessionToken 與 seatIndex；第一位為房主', async () => {
    await boot();
    const a = await join(await open(), '阿明');
    expect(a.res).toEqual({ ok: true, stateVersion: 0 });
    const wa = await a.welcome;
    expect(wa.seatIndex).toBe(0);
    expect(wa.isHost).toBe(true);
    expect(wa.sessionToken).toMatch(/^[0-9a-f]{64}$/);

    const b = await join(await open(), '小華');
    const wb = await b.welcome;
    expect(wb.seatIndex).toBe(1);
    expect(wb.isHost).toBe(false);
    expect(wb.sessionToken).not.toBe(wa.sessionToken);
  });

  it('A2 錯誤房間 PIN → INVALID；連續 5 次錯誤後 60 秒內一律拒絕', async () => {
    await boot();
    const c = await open();
    for (let i = 0; i < 5; i++) {
      const { res } = await join(c, '路人', '9999');
      expect(res).toMatchObject({ ok: false, code: 'INVALID', message: '房間 PIN 錯誤' });
    }
    // 鎖定中：正確 PIN 也拒絕
    const lockedRes = (await join(c, '路人')).res;
    expect(lockedRes).toMatchObject({ ok: false, code: 'INVALID' });
    expect(lockedRes.ok ? '' : lockedRes.message).toContain('60 秒');
    clock += 59_000;
    expect((await join(c, '路人')).res).toMatchObject({ ok: false, code: 'INVALID' });
    clock += 2_000;
    expect((await join(c, '路人')).res).toEqual({ ok: true, stateVersion: 0 });
    expect(server.room.seats).toHaveLength(1);
  });

  it('A3 帶 sessionToken 重連 → 回到原座位，不新增座位', async () => {
    await boot();
    const first = await open();
    const w = await (await join(first, '阿明')).welcome;
    await join(await open(), '小華');
    first.close();

    const again: Client = connect(`http://127.0.0.1:${server.port}`, {
      auth: { sessionToken: w.sessionToken },
      transports: ['websocket'],
      reconnection: false,
    });
    clients.push(again);
    const w2 = await new Promise<Welcome>((resolve) => again.once('S2C_WELCOME', resolve));
    expect(w2.seatIndex).toBe(0);
    expect(w2.playerId).toBe(w.playerId);
    expect(w2.isHost).toBe(true);
    expect(server.room.seats).toHaveLength(2);
    // 重連後仍是房主：房主指令不會被拒為 FORBIDDEN
    const r = await again.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
    expect(r).not.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('A4 非房主送 C2S_HOST_* → FORBIDDEN；大螢幕送玩家指令 → FORBIDDEN', async () => {
    await boot();
    await join(await open(), '房主');
    const guest = await open();
    await join(guest, '客人');
    const hostOnly = {
      C2S_HOST_START_GAME: {},
      C2S_HOST_PAUSE: { paused: true },
      C2S_HOST_UNDO: {},
      C2S_HOST_SET_BOT: { seatIndex: 0, bot: true },
      C2S_HOST_LIST_SAVES: {},
    };
    for (const [event, payload] of Object.entries(hostOnly)) {
      const r = await raw(guest, event, { clientMsgId: mid(), payload });
      expect(r, event).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    }
    const screen = await open({ screenKey: server.screenKey });
    const playerCmds = {
      C2S_JOIN_ROOM: { roomPin: PIN, nickname: '螢幕', seatPin: '0000' },
      C2S_ACTION: { type: 'ROLL' },
      C2S_DUEL_REPORT: { duelId: 'd1', winner: 'ATTACKER' },
    };
    for (const [event, payload] of Object.entries(playerCmds)) {
      const r = await raw(screen, event, { clientMsgId: mid(), payload });
      expect(r, event).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    }
    expect(server.room.seats).toHaveLength(2);
  });

  it('A5 同一 clientMsgId 送兩次 → 只執行一次，兩次回條相同', async () => {
    await boot();
    const c = await open();
    let welcomes = 0;
    c.on('S2C_WELCOME', () => welcomes++);
    const msg = {
      clientMsgId: 'dup-00000001',
      payload: { roomPin: PIN, nickname: '阿明', seatPin: '0000' },
    };
    const r1 = await c.emitWithAck('C2S_JOIN_ROOM', msg);
    const r2 = await c.emitWithAck('C2S_JOIN_ROOM', msg);
    expect(r2).toEqual(r1);
    expect(server.room.seats).toHaveLength(1);
    expect(welcomes).toBe(1);
    // 失敗的回條也一樣被保存
    const bad = {
      clientMsgId: 'dup-00000002',
      payload: { roomPin: '0001', nickname: 'x', seatPin: '0000' },
    };
    expect(await c.emitWithAck('C2S_JOIN_ROOM', bad)).toEqual(
      await c.emitWithAck('C2S_JOIN_ROOM', bad),
    );
  });

  it('A7 第 7 人加入 → 拒絕並回「房間已滿」', async () => {
    await boot();
    for (let i = 0; i < 6; i++) expect((await join(await open(), `玩家${i}`)).res.ok).toBe(true);
    const { res } = await join(await open(), '第七人');
    expect(res).toMatchObject({ ok: false, code: 'INVALID', message: '房間已滿' });
    expect(server.room.seats).toHaveLength(6);
  });

  it('A6 每個 C2S 事件各送 200 筆隨機資料 → 不崩潰，回條都是合法 CommandResult', async () => {
    await boot();
    const host = await open();
    await join(host, '房主');
    // 一半是合法外殼包隨機 payload（走到 payload 校驗），一半是整包隨機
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
      const results = await Promise.all(msgs.map((m) => raw(host, event, m)));
      for (const r of results) {
        const parsed = CommandResultSchema.safeParse(r);
        expect(parsed.success, `${event} ${JSON.stringify(r)}`).toBe(true);
        if (parsed.success && !parsed.data.ok) {
          expect(['INVALID', 'FORBIDDEN'], event).toContain(parsed.data.code);
        }
      }
    }
    // 伺服器仍活著、座位沒被亂資料改動
    expect(await raw(host, 'C2S_HELLO', { clientMsgId: mid(), payload: {} })).toMatchObject({
      ok: true,
    });
    expect(server.room.seats).toHaveLength(1);
  });

  it('A8 權限表涵蓋 C2S_PAYLOADS 每一個事件', () => {
    expect(Object.keys(PERMISSIONS).sort()).toEqual(Object.keys(C2S_PAYLOADS).sort());
    for (const roles of Object.values(PERMISSIONS)) expect(roles.length).toBeGreaterThan(0);
  });
});
