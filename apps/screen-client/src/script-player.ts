/**
 * 演出腳本佇列（規格書 §11.4）：依序播放，播完回 ACK；一次只播一段。
 * 不依賴 Phaser。
 */
export interface Script<A> {
  scriptId: string;
  actions: A[];
}

export function createScriptPlayer<A>(o: {
  play: (action: A, script: A[]) => Promise<void>;
  ack: (scriptId: string) => void;
  /** 佇列清空：可以畫最新投影了 */
  idle: () => void;
  /** 跳過演出：直接回 ACK */
  skip: boolean;
}) {
  const queue: Script<A>[] = [];
  let busy = false;

  async function run() {
    busy = true;
    for (let script = queue.shift(); script; script = queue.shift()) {
      try {
        if (!o.skip) for (const action of script.actions) await o.play(action, script.actions);
      } catch (e) {
        // 播放錯誤不能讓遊戲卡住：放棄這段，照樣回 ACK
        console.error('演出播放失敗', e);
      }
      o.ack(script.scriptId);
    }
    busy = false;
    o.idle();
  }

  return {
    push(script: Script<A>) {
      queue.push(script);
      // 跳過演出時 run 沒有任何 await，呼叫完就已經清空
      if (!busy) void run();
    },
    get busy() {
      return busy;
    },
    /** 還有腳本在排隊 */
    get behind() {
      return queue.length > 0;
    },
  };
}
