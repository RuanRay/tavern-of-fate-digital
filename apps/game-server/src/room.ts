/**
 * 記憶體中的房間（規格書 §2.2、§3.1）：房間 PIN、座位、sessionToken、座位 PIN。
 * sessionToken 與座位 PIN 只存雜湊（P2-03 A5）：明文 token 只在核發當下回給手機。
 * 檔案 I/O 一律留給 storage 模組（P2-16）。
 */
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  DEFAULT_HOUSE_RULES,
  type HouseRulesConfig,
  type Notice,
  type RoleId,
  DEFAULT_AUDIO,
  type AudioSettings,
} from '@tavern/protocol';
import type { GameSession } from './session.ts';

/** 大螢幕保留的公告則數 */
const NOTICE_KEEP = 5;

export const MAX_SEATS = 6;

export interface Seat {
  seatIndex: number;
  playerId: string;
  nickname: string;
  profileId: string;
  isHost: boolean;
  /** 全自動代行中（§13.5）。ponytail: 只存記憶體，伺服器重啟後房主需重新標記 */
  bot?: boolean;
  /** 本局是否曾全自動代行（寫進戰績） */
  autoPiloted?: boolean;
  /** sessionToken 的 SHA-256（token 為 256 位元隨機值，不需加鹽） */
  tokenHash: string;
  /** 座位 PIN 只有 4 位數：加鹽 scrypt */
  pinSalt: string;
  pinHash: string;
}

/** 入座或找回座位的結果：明文 token 只出現在這裡 */
export interface Issued {
  seat: Seat;
  token: string;
}

const newToken = () => randomBytes(32).toString('hex');
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const hashPin = (pin: string, salt: string) => scryptSync(pin, salt, 32).toString('hex');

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
  /** 伺服器重啟後等待房主決定接續的存檔（RESUME_LOBBY）；沒有時為 null */
  resumeSaveId: string | null = null;
  /** 進行中的換機接管（§13.2）：一次性接管碼只存在記憶體，只送房主手機 */
  takeovers = new Map<number, { code: string; expiresAt: number; resetPin?: boolean }>();
  /** 房主離線的開始時間；在線時為 null（§13.3 暫代） */
  hostOfflineSince: number | null = null;
  /** 房主離線已超過寬限時間：需要房主的操作改由暫代者處理 */
  hostDelegating = false;
  /** 大螢幕音量（§11.5）；啟動時帶入上次的設定 */
  audio: AudioSettings = DEFAULT_AUDIO;
  /** 下一局的房規；啟動時帶入上次開局用的房規（§13.7 house_rule_presets） */
  houseRules: HouseRulesConfig = DEFAULT_HOUSE_RULES;
  /** 大廳自選的角色（playerId → 角色），只在 roleMode 為 PICK 時有內容（§14） */
  readonly pickedRoles = new Map<string, RoleId>();
  /** 大廳中表示不喝酒的玩家（playerId），只給房主看 */
  readonly noAlcohol = new Set<string>();
  /** 大廳投影目前的版本；遊戲中的版本在 game.stateVersion */
  viewVersion = 0;
  /** 伺服器公告（換機、暫代房主、撤銷、伺服器擲骰裁決），公開顯示 */
  notices: Notice[] = [];
  private noticeSeq = 0;

  notice(kind: Notice['kind'], text: string, at: number): void {
    this.noticeSeq += 1;
    this.notices = [...this.notices, { seq: this.noticeSeq, kind, text, at }].slice(-NOTICE_KEEP);
  }

  /** 下一個投影版本：大廳與每一局共用同一串號碼，只增不減，客戶端才不會把新局當成舊訊息（§4.1） */
  nextVersion(): number {
    return Math.max(this.viewVersion, this.game?.stateVersion ?? 0) + 1;
  }

  get host(): Seat | undefined {
    return this.seats.find((s) => s.isHost);
  }

  constructor(pin = String(randomInt(0, 10000)).padStart(4, '0')) {
    this.pin = pin;
  }

  checkPin(pin: string): boolean {
    return samePin(pin, this.pin);
  }

  /** 入座；第一位為房主。房間已滿回 null */
  join(p: { nickname: string; seatPin: string; profileId?: string | undefined }): Issued | null {
    if (this.seats.length >= MAX_SEATS) return null;
    const used = new Set(this.seats.map((s) => s.seatIndex));
    const seatIndex = [...Array(MAX_SEATS).keys()].find((i) => !used.has(i)) ?? 0;
    // 玩過一局後座位重排過，空座位的號碼可能和別人的 playerId 相同，要另外挑沒用過的
    const ids = new Set(this.seats.map((s) => s.playerId));
    const playerId = [...Array(MAX_SEATS).keys()].map((i) => `p${i + 1}`).find((x) => !ids.has(x));
    if (!playerId) return null;
    const issued = this.draftSeat(p);
    Object.assign(issued.seat, { seatIndex, playerId, isHost: this.seats.length === 0 });
    this.seats.push(issued.seat);
    return issued;
  }

  /** 做好憑證但還沒入座的座位（中途加入等待期間用，只存雜湊） */
  draftSeat(p: { nickname: string; seatPin: string; profileId?: string | undefined }): Issued {
    const token = newToken();
    const pinSalt = randomBytes(16).toString('hex');
    const seat: Seat = {
      seatIndex: -1,
      playerId: '',
      nickname: p.nickname,
      profileId: p.profileId ?? randomBytes(8).toString('hex'),
      isHost: false,
      tokenHash: hashToken(token),
      pinSalt,
      pinHash: hashPin(p.seatPin, pinSalt),
    };
    return { seat, token };
  }

  /** 請離座位：token、接管碼與選好的角色一併作廢 */
  removeSeat(seat: Seat): void {
    this.seats.splice(this.seats.indexOf(seat), 1);
    this.takeovers.delete(seat.seatIndex);
    this.pickedRoles.delete(seat.playerId);
    this.noAlcohol.delete(seat.playerId);
  }

  /** 清掉符合條件的座位；房主被清掉時由剩下的第一位接任 */
  dropSeats(gone: (seat: Seat) => boolean): void {
    for (const s of this.seats.filter(gone)) this.removeSeat(s);
    const first = this.seats[0];
    if (first && !this.host) first.isHost = true;
  }

  /** 開局時依遊戲排定的座位順序重排（§6.1）；換機、找回座位、暫代房主與公告才會對到同一人 */
  reseat(turnOrder: readonly string[]): void {
    const codes = new Map(
      this.seats.map((s) => [s.playerId, this.takeovers.get(s.seatIndex)] as const),
    );
    this.takeovers.clear();
    for (const s of this.seats) {
      s.seatIndex = turnOrder.indexOf(s.playerId);
      const code = codes.get(s.playerId);
      if (code) this.takeovers.set(s.seatIndex, code);
    }
    this.seats.sort((a, b) => a.seatIndex - b.seatIndex);
  }

  /** 還原存檔時放回座位（只有雜湊，玩家以原手機的 token 歸位） */
  restoreSeats(seats: Seat[]): void {
    this.seats.splice(0, this.seats.length, ...seats);
  }

  byToken(token: string): Seat | undefined {
    const h = hashToken(token);
    return this.seats.find((s) => samePin(h, s.tokenHash));
  }

  byPlayerId(playerId: string): Seat | undefined {
    return this.seats.find((s) => s.playerId === playerId);
  }

  /** token 遺失時以座位 PIN 找回座位；成功時換發新 token，舊 token 失效 */
  reclaim(seatIndex: number, seatPin: string): Issued | null {
    const seat = this.seats.find((s) => s.seatIndex === seatIndex);
    if (!seat || !this.pinMatches(seat, seatPin)) return null;
    return this.issue(seat);
  }

  setSeatPin(seat: Seat, seatPin: string): void {
    seat.pinSalt = randomBytes(16).toString('hex');
    seat.pinHash = hashPin(seatPin, seat.pinSalt);
  }

  pinMatches(seat: Seat, seatPin: string): boolean {
    return samePin(hashPin(seatPin, seat.pinSalt), seat.pinHash);
  }

  /** 換發新 token，舊 token 立即失效 */
  issue(seat: Seat): Issued {
    const token = newToken();
    seat.tokenHash = hashToken(token);
    return { seat, token };
  }

  /** 作廢座位的 token（換機接管開始時），沒有人知道新值 */
  revoke(seat: Seat): void {
    seat.tokenHash = hashToken(newToken());
  }
}
