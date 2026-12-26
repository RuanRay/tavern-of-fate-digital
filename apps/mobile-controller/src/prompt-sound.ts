/** 手機提示音設定（規格書 §11.5）：只存在這支手機的 localStorage，不經伺服器 */
const KEY = 'tavern.promptSound';

export interface PromptSound {
  on: boolean;
  volume: number;
}

export function loadPromptSound(): PromptSound {
  const fallback = { on: true, volume: 70 };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '') as Partial<PromptSound>;
    return { ...fallback, ...saved };
  } catch {
    return fallback;
  }
}

export const savePromptSound = (value: PromptSound): void =>
  localStorage.setItem(KEY, JSON.stringify(value));
