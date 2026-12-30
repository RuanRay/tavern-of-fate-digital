/** 被代理者的稱呼（規格書 §12.4）；數值由公開投影的玩家資料顯示 */
export interface Proxy {
  seat: number;
  name: string;
  role: string;
}
