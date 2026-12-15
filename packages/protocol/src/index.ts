/**
 * 通訊合約（規格書 §4）。
 * 這是開啟包的最小版本，只放連線煙霧測試需要的型別。
 * 完整的訊息、DecisionRequest、VisualAction 由任務 P1-01 補齊，人類審查後凍結。
 */
import { z } from 'zod';

export const PROTOCOL_VERSION = '0.1.0';

/** 指令回條（規格書 §4.1） */
export const CommandResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), stateVersion: z.number().int().nonnegative() }),
  z.object({
    ok: z.literal(false),
    code: z.enum(['FORBIDDEN', 'STALE', 'INVALID', 'NOT_YOUR_TURN']),
    message: z.string(),
  }),
]);
export type CommandResult = z.infer<typeof CommandResultSchema>;

/** 每個客戶端指令的外層（規格書 §4.1） */
export const CommandEnvelopeSchema = <T extends z.ZodType>(payload: T) =>
  z.object({ clientMsgId: z.string().min(8).max(64), payload });

export const ServerInfoSchema = z.object({
  protocolVersion: z.string(),
  role: z.enum(['SCREEN', 'MOBILE']),
  serverTime: z.number(),
});
export type ServerInfo = z.infer<typeof ServerInfoSchema>;

/** 握手資料：手機帶 sessionToken（加入前可省略），大螢幕帶 screenKey（規格書 §3.1） */
export type HandshakeAuth = { sessionToken?: string } | { screenKey: string };

// P1-01 會在這兩個介面加入規格書 §4.2、§4.3 的全部事件
// eslint 不允許空介面，因此先放連線確認事件。
export interface ClientToServerEvents {
  C2S_HELLO: (
    msg: { clientMsgId: string; payload: Record<string, never> },
    ack: (r: CommandResult) => void,
  ) => void;
}
export interface ServerToClientEvents {
  S2C_SERVER_INFO: (payload: ServerInfo) => void;
}
