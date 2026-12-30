/** 鏡頭設定存在大螢幕這台電腦的瀏覽器裡，下次開局沿用。 */
export interface CameraPrefs {
  /** 關＝永遠全景 */
  follow: boolean;
  /** 減少動態：不平移縮放，改成淡出淡入 */
  reduced: boolean;
}
const KEY = 'tavern.camera';
const DEFAULTS: CameraPrefs = { follow: true, reduced: false };

export function loadPrefs(): CameraPrefs {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const read = (k: keyof CameraPrefs) => {
      const v: unknown =
        typeof saved === 'object' && saved !== null ? Reflect.get(saved, k) : undefined;
      return typeof v === 'boolean' ? v : DEFAULTS[k];
    };
    return { follow: read('follow'), reduced: read('reduced') };
  } catch {
    return DEFAULTS;
  }
}

export function savePrefs(prefs: CameraPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // 瀏覽器不給存：這次有效，下次回到預設
  }
}
