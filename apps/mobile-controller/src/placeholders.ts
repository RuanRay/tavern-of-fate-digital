/** 缺圖的佔位：角色代表色圓框＋名字第一個字。正式頭像到位後只改這裡（實作 AI 守則 §3.11） */
import type { RoleId } from '@tavern/protocol';

/** UI 規範第 2 節「角色代表色」 */
const ROLE_COLOR: Record<RoleId, string> = {
  TEMPLAR: '#9fb2c6',
  RANGER: '#8fa14b',
  MERCHANT: '#8a5a44',
  GAMBLER: '#4a6fb5',
  PRIEST: '#ede6d6',
  BARD: '#e07b39',
};

export const initial = (name: string) => [...name][0] ?? '';
export const roleFrame = (id: RoleId) => ({ borderColor: ROLE_COLOR[id] });
