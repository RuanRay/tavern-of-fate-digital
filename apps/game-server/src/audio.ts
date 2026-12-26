/** 大螢幕音量（任務 P2-26，規格書 §11.5）：伺服器保存，只送給大螢幕與房主（或暫代者） */
import type { AudioSettings, C2SPayload, CommandResult } from '@tavern/protocol';
import type { Room } from './room.ts';
import type { Storage } from './storage/index.ts';

interface Receiver {
  data: { role: string; playerId: string | null };
  emit: (event: 'S2C_AUDIO_SETTINGS', payload: AudioSettings) => unknown;
}

export function sendAudio(room: Room, hostId: string, sockets: Iterable<Receiver>): void {
  for (const s of sockets)
    if (s.data.role === 'SCREEN' || (s.data.playerId !== null && s.data.playerId === hostId))
      s.emit('S2C_AUDIO_SETTINGS', room.audio);
}

/** 只改有給的欄位；音量不是遊戲狀態，不寫動作紀錄、暫停中也能調 */
export function setAudio(
  room: Room,
  storage: Storage | null,
  p: C2SPayload<'C2S_HOST_SET_AUDIO'>,
): CommandResult {
  room.audio = {
    master: p.master ?? room.audio.master,
    music: p.music ?? room.audio.music,
    sfx: p.sfx ?? room.audio.sfx,
    muted: p.muted ?? room.audio.muted,
  };
  storage?.setAudio(room.audio);
  return { ok: true, stateVersion: 0 };
}
