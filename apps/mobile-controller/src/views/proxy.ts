/** 被代理者給代理人看的公開資料（規格書 §12.4） */
export interface Proxy {
  seat: number;
  name: string;
  role: string;
  hp: number;
  crystals: number;
  /** 沒有聖物時為空字串 */
  relic: string;
}
