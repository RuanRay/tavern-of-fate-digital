/**
 * 記憶體中的房間（規格書 §2.2、§3.1）：房間 PIN、座位、sessionToken、座位 PIN。
 * 檔案 I/O 一律留給 storage 模組（P2-16）。
 */
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { GameSession } from './session.ts';

export const MAX_SEATS = 6;

export interface Seat {
  seatIndex: number;
  playerId: string;
  nickname: string;
  seatPin: string;
  sessionToken: string;
  profileId: string;
  isHost: boolean;
}

const newToken = () => randomBytes(32).toString('hex');

/** 固定時間比較，避免從回應時間猜出 PIN */
export function samePin(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class Room {
  readonly pin: string;
  readonly seats: Seat[] = [];
  /** 進行中（或剛結束）的一局；大廳時為 null */
  game: GameSession | null = null;

  constructor(pin = String(randomInt(0, 10000)).padStart(4, '0')) {
    this.pin = pin;
  }

  checkPin(pin: string): boolean {
    return samePin(pin, this.pin);
  }

  /** 入座；第一位為房主。房間已滿回 null */
  join(p: { nickname: string; seatPin: string; profileId?: string | undefined }): Seat | null {
    if (this.seats.length >= MAX_SEATS) return null;
    const used = new Set(this.seats.map((s) => s.seatIndex));
    const seatIndex = [...Array(MAX_SEATS).keys()].find((i) => !used.has(i)) ?? 0;
    const seat: Seat = {
      seatIndex,
      playerId: `p${seatIndex + 1}`,
      nickname: p.nickname,
      seatPin: p.seatPin,
      sessionToken: newToken(),
      profileId: p.profileId ?? randomBytes(8).toString('hex'),
      isHost: this.seats.length === 0,
    };
    this.seats.push(seat);
    return seat;
  }

  byToken(token: string): Seat | undefined {
    return this.seats.find((s) => samePin(token, s.sessionToken));
  }

  byPlayerId(playerId: string): Seat | undefined {
    return this.seats.find((s) => s.playerId === playerId);
  }

  /** token 遺失時以座位 PIN 找回座位；成功時換發新 token，舊 token 失效 */
  reclaim(seatIndex: number, seatPin: string): Seat | null {
    const seat = this.seats.find((s) => s.seatIndex === seatIndex);
    if (!seat || !samePin(seatPin, seat.seatPin)) return null;
    seat.sessionToken = newToken();
    return seat;
  }
}
