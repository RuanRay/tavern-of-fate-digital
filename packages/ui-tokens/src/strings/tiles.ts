/** 棋盤格效果：逐字取自設計文件「格子效果」表（最終版修訂 1）。沒有效果的欄位省略 */
export interface TileText {
  name: string;
  stay: string;
  pass?: string;
  ghost?: string;
}

export const TILE_TEXTS: Record<string, TileText[]> = {
  START: [{ name: '起點', stay: '+4 晶石', pass: '+4 晶石' }],
  FORTUNE: [{ name: '占卜帳篷', stay: '抽 1 張小牌' }],
  TAVERN: [
    { name: '酒館（無主）', stay: '可用買價買下' },
    {
      name: '酒館（別人的）',
      stay: '你喝 1，地主從銀行領 2 晶石；同區兩間屬同一地主時喝 2、地主領 3',
    },
    { name: '酒館（自己的）', stay: '領 1 晶石' },
  ],
  TRIAL: [{ name: '試煉之地', stay: '發起對決', ghost: '向最近的活人發起亡魂對決' }],
  TEMPLE: [
    {
      name: '神殿',
      stay: '免費抽 1 張大牌；聖物護送者獲勝',
      pass: '可付 5 晶石抽 1 張大牌；聖物護送者獲勝',
      ghost: '+1 魂火',
    },
  ],
  GUILD: [
    {
      name: '冒險者工會',
      stay: '免費取得道具牌庫頂 1 張',
      pass: '可付 5 晶石取得道具牌庫頂 1 張',
    },
  ],
  BLACK_MARKET: [
    {
      name: '黑市',
      stay: '購買展示列 1 張，便宜 2 晶石（聖物付售價，不打折）',
      pass: '可購買展示列 1 張，付原價（聖物付售價 +2）',
    },
  ],
  CASINO: [{ name: '賭場', stay: '全場骰局' }],
  DRUNK_ALLEY: [{ name: '醉倒巷', stay: '喝 1，然後付 3 晶石，或下次行動暫停，二選一' }],
  GRAVEYARD: [{ name: '墓園', stay: '喝 1', ghost: '+2 魂火' }],
  MONASTERY: [
    {
      name: '修道院',
      stay: '醉意 −2；到你下次行動前不會成為任何對決的對手（聖物持有者除外）',
    },
  ],
};
