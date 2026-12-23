import { beforeEach, describe, expect, it, vi } from 'vitest';

type Fn = (...args: unknown[]) => void;
/** 假 Socket：只記錄監聽器，由測試觸發伺服器事件 */
const fake = vi.hoisted(() => {
  const on = new Map<string, Fn>();
  const socket = {
    io: { on: (e: string, fn: Fn) => on.set(`io:${e}`, fn) },
    on: (e: string, fn: Fn) => on.set(e, fn),
    connect: vi.fn(),
  };
  return { on, socket, auth: null as null | ((cb: Fn) => void) };
});
vi.mock('socket.io-client', () => ({
  io: (opts: { auth: (cb: Fn) => void }) => {
    fake.auth = opts.auth;
    return fake.socket;
  },
}));

const fire = (event: string, ...args: unknown[]) => {
  const fn = fake.on.get(event);
  if (!fn) throw new Error(`沒有監聽 ${event}`);
  fn(...args);
};
const view = (stateVersion: number) => ({
  stateVersion,
  publicView: { phase: `v${stateVersion}` },
});
const auth = () => {
  let got: unknown;
  fake.auth?.((x) => (got = x));
  return got;
};

async function load() {
  vi.resetModules();
  return (await import('../src/connection.ts')).net;
}

beforeEach(() => {
  vi.stubGlobal('location', { search: '' });
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
});

describe('P2-07 連線', () => {
  it('stateVersion：只丟棄小於目前版本的投影，重新連線後重新起算（規格書 §4.1）', async () => {
    const net = await load();
    fire('connect');
    fire('S2C_VIEW', view(5));
    fire('S2C_VIEW', view(4));
    expect(net.view?.phase).toBe('v5');
    fire('S2C_VIEW', { ...view(5), publicView: { phase: 'v5 重送' } });
    expect(net.view?.phase).toBe('v5 重送');
    fire('disconnect', 'transport close');
    fire('connect');
    fire('S2C_VIEW', view(1));
    expect(net.view?.phase).toBe('v1');
  });

  it('A5 核發的 sessionToken 存下來，之後每次連線都帶上；座位被收回就清除並重新連線', async () => {
    const net = await load();
    expect(auth()).toEqual({});
    fire('S2C_WELCOME', { sessionToken: 'tok-1' });
    expect(auth()).toEqual({ sessionToken: 'tok-1' });
    fire('S2C_SEAT_REVOKED', { reason: 'KICKED' });
    expect(auth()).toEqual({});
    expect(net.notice).not.toBe('');
    fire('disconnect', 'io server disconnect');
    expect(fake.socket.connect).toHaveBeenCalled();
  });
});

describe('P2-13 連線層', () => {
  it('斷線時不送指令（避免重連後補送）', async () => {
    await load();
    const { send } = await import('../src/connection.ts');
    fire('disconnect', 'transport close');
    expect(await send('C2S_ACTION', { type: 'ROLL' })).toContain('沒有連線');
  });

  it('A2 收到接手的 S2C_SEAT_REVOKED 後停止重連', async () => {
    const net = await load();
    fake.socket.connect.mockClear();
    fire('S2C_SEAT_REVOKED', { reason: 'TAKEOVER' });
    fire('disconnect', 'io server disconnect');
    expect(net.revoked).toBe(true);
    expect(fake.socket.connect).not.toHaveBeenCalled();
  });
});
