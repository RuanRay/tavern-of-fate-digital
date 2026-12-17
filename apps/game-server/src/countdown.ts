/** 可暫停的倒數（§13.8）：暫停時記下剩餘時間，繼續時至少補回 minMs */
export class Countdown {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private deadline = 0;
  private left: number | null = null;
  private fn: () => void = () => undefined;

  constructor(private readonly now: () => number) {}

  start(ms: number, fn: () => void): void {
    this.clear();
    this.fn = fn;
    this.deadline = this.now() + ms;
    this.timer = setTimeout(() => {
      this.timer = null;
      fn();
    }, ms);
  }

  pause(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.left = Math.max(0, this.deadline - this.now());
  }

  resume(minMs: number): void {
    if (this.left === null) return;
    const ms = Math.max(this.left, minMs);
    this.left = null;
    this.start(ms, this.fn);
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.left = null;
  }

  /** 進行中（含暫停中）時的預計到期時間；沒有倒數時為 null */
  get endsAt(): number | null {
    if (this.timer) return this.deadline;
    return this.left === null ? null : this.now() + this.left;
  }
}
