/** 卡牌圖檔在 `apps/screen-client/public/assets/` 底下的路徑（檔名就是卡表的 templateId） */
export const ART_BACK = { tarot: 'art/tarot_back.webp', item: 'backs/back_item.webp' } as const;

export function artPath(templateId: string): string {
  if (templateId.startsWith('ITEM_')) return `items/${templateId}.webp`;
  if (/^(MAJOR|CUPS|SWORDS|WANDS|PENTACLES)_/.test(templateId)) return `tarot/${templateId}.webp`;
  return `art/relic_${templateId.toLowerCase()}.webp`;
}
