import { expect, it } from 'vitest';
import { Room } from '../src/room.ts';

const join = (room: Room, nickname: string) => {
  const r = room.join({ nickname, seatPin: '1111' });
  if (!r) throw new Error('入座失敗');
  return r.seat;
};

it('重排座位後：接管碼跟著人走；補進空座位的新玩家不會拿到別人的 playerId', () => {
  const room = new Room('1234');
  const [a, b, c] = ['甲', '乙', '丙'].map((n) => join(room, n));
  if (!a || !b || !c) throw new Error('座位不足');
  room.takeovers.set(b.seatIndex, { code: '123456', expiresAt: 1 });
  room.reseat([c.playerId, a.playerId, b.playerId]);
  expect(room.seats.map((s) => [s.seatIndex, s.nickname])).toEqual([
    [0, '丙'],
    [1, '甲'],
    [2, '乙'],
  ]);
  expect([...room.takeovers.keys()]).toEqual([b.seatIndex]);

  room.removeSeat(c); // 空出 0 號，但 p1 還是甲
  const d = join(room, '丁');
  expect(d.seatIndex).toBe(0);
  expect(new Set(room.seats.map((s) => s.playerId)).size).toBe(3);
});
