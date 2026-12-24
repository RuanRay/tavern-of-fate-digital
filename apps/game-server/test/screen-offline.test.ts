import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction, type EngineAction } from '@tavern/game-rules';
import type { ClientToServerEvents, PublicView, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
interface Peer {
  c: Client;
  pid: string;
  views: { stateVersion: number; publicView: PublicView }[];
  scripts: number;
}

let server: GameServer;
const clients: Client[] = [];
let seq = 0;
const env = <P>(payload: P) => ({ clientMsgId: `scr-${String(++seq).padStart(6, '0')}`, payload });

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.close();
});

async function open(auth: Record<string, string> = {}): Promise<Peer> {
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
    auth,
  });
  clients.push(c);
  const peer: Peer = { c, pid: '', views: [], scripts: 0 };
  c.on('S2C_WELCOME', (w) => (peer.pid = w.playerId));
  c.on('S2C_VIEW', (v) => peer.views.push(v));
  c.on('S2C_EXECUTE_SCRIPT', () => (peer.scripts += 1));
  await new Promise((r) => c.on('connect', () => r(null)));
  return peer;
}

/** 演出逾時設得很長：只要有任何一步在等大螢幕，測試就會逾時 */
async function start() {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    seed: [5, 6, 7, 8],
    scriptAckMs: 60_000,
    decisionTimeoutMs: 600_000,
  });
  const phones: Peer[] = [];
  for (let i = 0; i < 3; i++) {
    const p = await open();
    await p.c.emitWithAck(
      'C2S_JOIN_ROOM',
      env({ roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' }),
    );
    phones.push(p);
  }
  return phones;
}

const game = () => {
  const g = server.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
async function until(cond: () => boolean) {
  const end = Date.now() + 2000;
  while (!cond()) {
    if (Date.now() > end) throw new Error('等待逾時');
    await new Promise((r) => setTimeout(r, 5));
  }
}
const latest = (p: Peer) => p.views.at(-1);
const synced = (phones: Peer[]) =>
  until(() => phones.every((p) => latest(p)?.stateVersion === game().stateVersion));

/** 由本人的手機送出目前這一步；不是手機指令的步驟（逾時等）回 false */
async function act(phones: Peer[], a: EngineAction): Promise<boolean> {
  if (a.type !== 'PLAYER_ACTION' && a.type !== 'DECIDE') return false;
  const c = phones.find((p) => p.pid === a.playerId)?.c;
  if (!c) throw new Error('找不到玩家');
  const result =
    a.type === 'PLAYER_ACTION'
      ? await c.emitWithAck('C2S_ACTION', env(a.action))
      : await c.emitWithAck(
          'C2S_DECISION_RESPONSE',
          env({ decisionId: a.decisionId, choice: { optionIds: a.optionIds } }),
        );
  expect(result).toMatchObject({ ok: true });
  return true;
}

describe('P2-22 大螢幕離線', () => {
  it('A1 大螢幕離線後，手機完成 5 個動作都不必等演出', async () => {
    const phones = await start();
    const screen = await open({ screenKey: server.screenKey });
    await phones[0]?.c.emitWithAck('C2S_HOST_START_GAME', env({}));
    await synced(phones);
    screen.c.close();
    await until(() => latest(phones[0] as Peer)?.publicView.screenOnline === false);
    const rand = makeRand(8);
    let done = 0;
    for (let i = 0; i < 60 && done < 5; i++) {
      const a = randomAction(game().state, rand);
      if (!a) throw new Error('沒有合法動作');
      if (await act(phones, a)) done += 1;
      else game().dispatch(a);
      await synced(phones);
    }
    expect(done).toBe(5);
  });

  it('A2 大螢幕重連後收到最新畫面，不重播舊演出', async () => {
    const phones = await start();
    await phones[0]?.c.emitWithAck('C2S_HOST_START_GAME', env({}));
    const rand = makeRand(8);
    for (let i = 0; i < 20; i++) {
      const a = randomAction(game().state, rand);
      if (a) game().dispatch(a);
    }
    const screen = await open({ screenKey: server.screenKey });
    await until(() => latest(screen)?.stateVersion === game().stateVersion);
    await until(() => latest(phones[0] as Peer)?.publicView.screenOnline === true);
    expect(screen.scripts).toBe(0);
  });

  it('A3 第二個大螢幕連上時舊的被斷開，手機仍顯示大螢幕在線', async () => {
    const phones = await start();
    const first = await open({ screenKey: server.screenKey });
    const reason = new Promise((r) => first.c.on('disconnect', r));
    const second = await open({ screenKey: server.screenKey });
    expect(await reason).toBe('io server disconnect');
    await until(() => latest(second) !== undefined);
    expect(second.c.connected).toBe(true);
    expect(latest(phones[0] as Peer)?.publicView.screenOnline).toBe(true);
  });
});
