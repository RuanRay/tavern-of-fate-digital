/** 不變量（規格書 §15.1 INV-01～INV-08；INV-09 隱私由 projection 的外洩檢查器負責） */
import { BOARD_INDEX } from '@tavern/catalog';
import type { GameState } from './state/types.ts';

export interface InvariantOptions {
  /** 回合結束時檢查（INV-02 手牌上限、INV-05 醉意收斂） */
  settled?: boolean;
}

export function checkInvariants(s: GameState, opts: InvariantOptions = {}): string[] {
  const errs: string[] = [];
  // INV-01 卡牌守恆
  const tarot = Object.keys(s.tarot);
  const minor = tarot.filter((id) => !s.tarot[id]?.templateId.startsWith('MAJOR_')).length;
  if (tarot.length !== 78 || minor !== 56)
    errs.push(`INV-01 塔羅數量 ${tarot.length}／小牌 ${minor}`);
  if (Object.keys(s.items).length !== 91)
    errs.push(`INV-01 道具數量 ${Object.keys(s.items).length}`);
  const all = [...tarot, ...Object.keys(s.items), ...Object.keys(s.relics)];
  if (all.length !== 78 + 91 + 3) errs.push('INV-01 卡牌總數不對');
  for (const id of all) if (!s.zones[id]) errs.push(`INV-01 ${id} 沒有所在區`);
  const deckMap: [keyof GameState['decks'], string][] = [
    ['minor', 'MINOR_DECK'],
    ['minorDiscard', 'MINOR_DISCARD'],
    ['major', 'MAJOR_DECK'],
    ['majorDiscard', 'MAJOR_DISCARD'],
    ['item', 'ITEM_DECK'],
    ['itemDiscard', 'ITEM_DISCARD'],
    ['blackMarket', 'BLACK_MARKET'],
  ];
  const seen = new Set<string>();
  for (const [key, zone] of deckMap) {
    for (const id of s.decks[key]) {
      if (seen.has(id)) errs.push(`INV-01 ${id} 同時在兩個牌堆`);
      seen.add(id);
      if (s.zones[id]?.zone !== zone)
        errs.push(`INV-01 ${id} 在 ${key} 但區域是 ${s.zones[id]?.zone ?? '無'}`);
    }
  }
  for (const [id, z] of Object.entries(s.zones)) {
    const pair = deckMap.find(([, zone]) => zone === z.zone);
    if (pair && !s.decks[pair[0]].includes(id))
      errs.push(`INV-01 ${id} 區域 ${z.zone} 不在牌堆陣列`);
  }
  // INV-02、INV-03
  const relicCount: Record<string, number> = {};
  const itemCount: Record<string, number> = {};
  const majorCount: Record<string, number> = {};
  for (const z of Object.values(s.zones)) {
    if (z.zone === 'RELIC_HELD') relicCount[z.playerId] = (relicCount[z.playerId] ?? 0) + 1;
    if (z.zone === 'HAND_ITEM') itemCount[z.playerId] = (itemCount[z.playerId] ?? 0) + 1;
    if (z.zone === 'HAND_MAJOR') majorCount[z.playerId] = (majorCount[z.playerId] ?? 0) + 1;
  }
  for (const [pid, n] of Object.entries(relicCount))
    if (n > 1) errs.push(`INV-03 ${pid} 持有 ${n} 件聖物`);
  if (opts.settled) {
    for (const [pid, n] of Object.entries(itemCount))
      if (n > 4) errs.push(`INV-02 ${pid} 道具 ${n} 張`);
    for (const [pid, n] of Object.entries(majorCount))
      if (n > 2) errs.push(`INV-02 ${pid} 大牌 ${n} 張`);
  }
  // INV-04、INV-05、INV-07
  for (const p of Object.values(s.players)) {
    if (p.isGhost) {
      if (p.hp !== 0) errs.push(`INV-04 亡魂 ${p.id} 生命 ${p.hp}`);
      if (p.soulFire < 0 || p.soulFire > 12) errs.push(`INV-04 亡魂 ${p.id} 魂火 ${p.soulFire}`);
    } else {
      if (p.hp < 0 || p.hp > p.maxHp) errs.push(`INV-04 ${p.id} 生命 ${p.hp}`);
      if (p.drunkenness < 0 || p.drunkenness > 5) errs.push(`INV-04 ${p.id} 醉意 ${p.drunkenness}`);
      if (p.soulFire !== 0) errs.push(`INV-04 ${p.id} 活人魂火 ${p.soulFire}`);
      if (opts.settled && p.drunkenness > 4 && s.phase !== 'GAME_OVER')
        errs.push(`INV-05 ${p.id} 回合結束醉意 ${p.drunkenness}`);
    }
    if (p.crystals < 0) errs.push(`INV-04 ${p.id} 晶石 ${p.crystals}`);
    if (p.tileId < 0 || p.tileId >= BOARD_INDEX.size) errs.push(`INV-07 ${p.id} 格號 ${p.tileId}`);
  }
  const trapTiles = s.traps.map((t) => t.tileId);
  if (new Set(trapTiles).size !== trapTiles.length) errs.push('INV-07 同一格有兩個捕獸夾');
  // INV-06
  if (s.turn.chainUsed > 1) errs.push(`INV-06 連鎖移動 ${s.turn.chainUsed}`);
  // INV-08
  const round = JSON.stringify(JSON.parse(JSON.stringify(s)));
  if (round !== JSON.stringify(s)) errs.push('INV-08 狀態無法完整序列化');
  return errs;
}
