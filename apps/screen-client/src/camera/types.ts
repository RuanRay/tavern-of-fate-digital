/** 大螢幕鏡頭的共用型別（任務 P3-09）。平面版與日後的 2.5D 版共用同一個導演。 */
export type CameraShot =
  /** 全景：整個棋盤 */
  | { kind: 'OVERVIEW' }
  | { kind: 'FOCUS_TILE'; tileId: number }
  /** 跟著移動中的棋子 */
  | { kind: 'FOLLOW_TOKEN'; playerId: string }
  /** 把幾格同時框進畫面 */
  | { kind: 'FRAME_TILES'; tileIds: number[] }
  /** 中央內庭（黑市、星座、月相） */
  | { kind: 'COURT' }
  | { kind: 'HOLD' };

export interface CameraCue {
  shot: CameraShot;
  /** 移動時間；0＝直接切 */
  durationMs: number;
  /** 到位後至少停留 */
  holdMs: number;
}

/** 一個演出步驟的鏡頭：before 到位後才開始演，after 演完再動 */
export interface Shots {
  before: CameraCue[];
  after: CameraCue[];
}

export interface Point {
  x: number;
  y: number;
}

export interface CameraRig {
  /** 到位並停留完才 resolve */
  apply(cue: CameraCue): Promise<void>;
  /** 立即到位，無動畫 */
  snap(shot: CameraShot): void;
  /** 跟著一個會移動的物件，直到下一個鏡頭 */
  follow(target: Point): void;
}
