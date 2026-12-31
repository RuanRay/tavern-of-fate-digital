/** 卡牌圖檔在 `apps/screen-client/public/assets/` 底下的路徑（檔名就是卡表的 templateId） */
export const ART_BACK = { tarot: 'art/tarot_back.webp', item: 'backs/back_item.webp' } as const;

export function artPath(templateId: string): string {
  if (templateId.startsWith('ITEM_')) return `items/${templateId}.webp`;
  if (/^(MAJOR|CUPS|SWORDS|WANDS|PENTACLES)_/.test(templateId)) return `tarot/${templateId}.webp`;
  return `art/relic_${templateId.toLowerCase()}.webp`;
}

/** 星座牌背 */
export const CONSTELLATION_BACK = 'backs/back_constellation.webp';
export const BOARD_ART = 'board/background.webp';

export const avatarArt = (roleId: string): string => `avatars/avatar_${roleId.toLowerCase()}.webp`;

/** 格子插圖拼圖的切割順序：特殊格依類型、酒館依店名 */
const SPECIAL_TILES = [
  'START',
  'FORTUNE',
  'TRIAL',
  'TEMPLE',
  'GUILD',
  'BLACK_MARKET',
  'CASINO',
  'DRUNK_ALLEY',
  'GRAVEYARD',
  'MONASTERY',
];
const TAVERN_TILES = [
  '白鴿酒窖',
  '滿溢之杯',
  '烈焰麥酒館',
  '凱旋酒廳',
  '金秤酒肆',
  '豐年酒坊',
  '斷劍酒吧',
  '烏鴉酒棧',
];

export function tileArt(type: string, name: string): string {
  const [kind, index] =
    type === 'TAVERN'
      ? ['tavern', TAVERN_TILES.indexOf(name)]
      : ['special', SPECIAL_TILES.indexOf(type)];
  return `tiles/tile_${kind}_${String(index + 1).padStart(2, '0')}.webp`;
}
