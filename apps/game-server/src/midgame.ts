/** 中途加入：申請、房主核准、回合結束時加入（任務 P2-25，規格書 §13.11）。能不能加入一律問引擎 */
import { randomBytes, randomUUID } from 'node:crypto';
import { applyAction, type EngineAction, type GameState } from '@tavern/game-rules';
import type { C2SPayload, CommandResult, RoleId, ServerToClientEvents } from '@tavern/protocol';
import { MAX_SEATS, type Issued, type Room } from './room.ts';
import type { RecordsDb } from './storage/records.ts';

export const JOIN_TTL_MS = 3 * 60_000;

type Status = Parameters<ServerToClientEvents['S2C_JOIN_PENDING']>[0]['status'];
type JoinRequest = Parameters<ServerToClientEvents['S2C_JOIN_REQUEST']>[0];

/** 申請者目前的連線；斷線重連後重送申請會換成新的 */
export interface Applicant {
  conn: { playerId: string | null };
  connected: () => boolean;
  pending: (payload: { requestId: string; status: Status }) => void;
  welcome: (issued: Issued) => void;
}

interface Pending extends Issued, JoinRequest {
  applicant: Applicant;
  timer: ReturnType<typeof setTimeout>;
  approved: boolean;
  insertAfter: string | undefined;
  roleId: RoleId | undefined;
}

const OK: CommandResult = { ok: true, stateVersion: 0 };
const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });

export class MidgameJoins {
  private readonly list = new Map<string, Pending>();

  constructor(
    private readonly room: Room,
    private readonly now: () => number,
    private readonly records: RecordsDb | null,
    /** 把新申請送給房主 */
    private readonly notifyHost: (request: JoinRequest) => void,
    private readonly ttlMs = JOIN_TTL_MS,
  ) {}

  /** 房主還沒回覆的申請（房主面板用） */
  waiting(): JoinRequest[] {
    return [...this.list.values()]
      .filter((r) => !r.approved)
      .map(({ requestId, nickname, expiresAt }) => ({ requestId, nickname, expiresAt }));
  }

  /** 房間 PIN 已由呼叫端檢查 */
  request(applicant: Applicant, p: C2SPayload<'C2S_REQUEST_MIDGAME_JOIN'>): CommandResult {
    const { room } = this;
    if (!room.game) return invalid('遊戲還沒開始，請直接加入');
    if (applicant.conn.playerId && room.byPlayerId(applicant.conn.playerId))
      return invalid('你已經入座');
    // 同一支手機重連後重送：暱稱與座位 PIN 相符就接回原本的申請
    const same = [...this.list.values()].find(
      (r) => r.seat.nickname === p.nickname && room.pinMatches(r.seat, p.seatPin),
    );
    if (same) {
      same.applicant = applicant;
      this.tell(same, same.approved ? 'WAITING_TURN_END' : 'WAITING_HOST');
      return OK;
    }
    if (p.profileId && room.seats.some((s) => s.profileId === p.profileId))
      return invalid('這份玩家資料已經入座');
    // 隨機模式不讓申請者指定角色
    const roleId = room.game.state.houseRules.roleMode === 'PICK' ? p.roleId : undefined;
    if (roleId && this.roleTaken(room.game.state, roleId)) return invalid('這個角色已被選');
    const error = applyAction(room.game.state, this.action(p.nickname)).error;
    if (error) return invalid(error);
    if (room.seats.length + this.list.size >= MAX_SEATS) return invalid('已經沒有空位');
    const requestId = randomUUID().slice(0, 8);
    const expiresAt = this.now() + this.ttlMs;
    const pending: Pending = {
      ...room.draftSeat(p),
      requestId,
      nickname: p.nickname,
      expiresAt,
      applicant,
      approved: false,
      insertAfter: undefined,
      roleId,
      timer: setTimeout(() => this.drop(requestId, 'EXPIRED'), this.ttlMs),
    };
    this.list.set(requestId, pending);
    this.tell(pending, 'WAITING_HOST');
    this.notifyHost({ requestId, nickname: p.nickname, expiresAt });
    room.game.broadcast();
    return OK;
  }

  /** 只能取消自己這條連線送出（或重連接回）的申請 */
  cancel(conn: Applicant['conn'], payload: unknown): CommandResult {
    const { requestId } = payload as C2SPayload<'C2S_CANCEL_MIDGAME_JOIN'>;
    const r = this.list.get(requestId);
    if (!r || r.applicant.conn !== conn)
      return { ok: false, code: 'STALE', message: '這個申請已經處理過' };
    clearTimeout(r.timer);
    this.list.delete(requestId);
    this.room.game?.broadcast();
    return OK;
  }

  answer(p: C2SPayload<'C2S_HOST_ANSWER_JOIN'>): CommandResult {
    const r = this.list.get(p.requestId);
    if (!r || r.approved) return { ok: false, code: 'STALE', message: '這個申請已經處理過' };
    if (!p.approve) this.drop(p.requestId, 'REJECTED');
    else {
      clearTimeout(r.timer);
      r.approved = true;
      r.insertAfter = p.insertAfterPlayerId;
      this.tell(r, 'WAITING_TURN_END');
    }
    this.room.game?.broadcast();
    return OK;
  }

  /** 回合換人時讓核准的人入座；申請者暫時斷線就等下一回合 */
  turnEnded(): void {
    for (const r of [...this.list.values()]) {
      const g = this.room.game;
      if (!g || !r.approved || !r.applicant.connected()) continue;
      const action = this.action(r.seat.nickname, r.insertAfter, r.roleId);
      const next = applyAction(g.state, action);
      if (next.error) {
        this.drop(r.requestId, 'REJECTED');
        continue;
      }
      r.seat.playerId = action.playerId;
      this.room.seats.push(r.seat);
      // 引擎重排了座號，房間座位要跟著對上（存檔與投影才正確）
      this.room.reseat(next.state.turnOrder);
      if (!g.dispatch(action).ok) {
        this.room.removeSeat(r.seat);
        continue;
      }
      this.list.delete(r.requestId);
      this.records?.touchProfile(r.seat.profileId, r.seat.nickname, this.now());
      r.applicant.conn.playerId = r.seat.playerId;
      r.applicant.welcome({ seat: r.seat, token: r.token });
      this.tell(r, 'JOINED');
    }
  }

  /** 遊戲結束或換局：剩下的申請全部作廢 */
  clear(): void {
    for (const id of [...this.list.keys()]) this.drop(id, 'REJECTED');
  }

  private roleTaken(state: GameState, roleId: RoleId): boolean {
    return (
      Object.values(state.players).some((x) => x.roleId === roleId) ||
      [...this.list.values()].some((r) => r.roleId === roleId)
    );
  }

  private action(nickname: string, insertAfter?: string, roleId?: RoleId) {
    const used = new Set(this.room.seats.map((s) => s.playerId));
    const playerId =
      [...Array(MAX_SEATS).keys()].map((i) => `p${i + 1}`).find((id) => !used.has(id)) ??
      randomBytes(4).toString('hex');
    return {
      type: 'PLAYER_JOIN',
      playerId,
      nickname,
      ...(insertAfter ? { insertAfterPlayerId: insertAfter } : {}),
      ...(roleId ? { roleId } : {}),
    } satisfies EngineAction;
  }

  private tell(r: Pending, status: Status): void {
    r.applicant.pending({ requestId: r.requestId, status });
  }

  private drop(requestId: string, status: 'REJECTED' | 'EXPIRED'): void {
    const r = this.list.get(requestId);
    if (!r) return;
    clearTimeout(r.timer);
    this.list.delete(requestId);
    this.tell(r, status);
    this.room.game?.broadcast();
  }
}
