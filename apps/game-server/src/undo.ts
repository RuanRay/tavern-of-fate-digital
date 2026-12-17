/** 撤銷上一步的指令處理（任務 P2-05，規格書 §13.6）；動作歷史見 undo-history.ts。 */
import { randomUUID } from 'node:crypto';
import type { C2SPayload, CommandResult } from '@tavern/protocol';
import type { Room } from './room.ts';

/** 這裡用到的指令 context（與 commands.ts 分開定義以免循環依賴） */
export interface UndoContext {
  room: Room;
  conn: { playerId: string | null };
}

const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });

/** 房主要求撤銷：動作者在線時先問他；動作者是房主或離線時由房主直接決定 */
export function requestUndo(ctx: UndoContext): CommandResult {
  const g = ctx.room.game;
  const hostId = ctx.conn.playerId;
  if (!g || !hostId) return invalid('遊戲尚未開始');
  const t = g.history.target(g.state);
  if (typeof t === 'string') return invalid(t);
  if (t.actorId === hostId || !g.isOnline(t.actorId)) return g.undo();
  g.askUndo({ requestId: randomUUID().slice(0, 8), responderId: t.actorId, actionText: t.text });
  return { ok: true, stateVersion: g.stateVersion };
}

export function respondUndo(ctx: UndoContext, p: C2SPayload<'C2S_UNDO_RESPONSE'>): CommandResult {
  const g = ctx.room.game;
  const req = g?.undoRequest;
  if (!g || !req || req.requestId !== p.requestId)
    return { ok: false, code: 'STALE', message: '這個請求已經過期' };
  if (req.responderId !== ctx.conn.playerId)
    return { ok: false, code: 'FORBIDDEN', message: '這不是給你的請求' };
  if (p.accept) return g.undo();
  g.askUndo(null);
  return { ok: true, stateVersion: g.stateVersion };
}
