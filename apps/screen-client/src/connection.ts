import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';

export type ScreenSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** 大螢幕以網址參數 ?key= 取得 screenKey（MVP；Electron 版由主程序注入，規格書 §3.1） */
export function connectScreen(): ScreenSocket {
  const screenKey = new URLSearchParams(location.search).get('key') ?? '';
  return io({ auth: { screenKey } });
}
