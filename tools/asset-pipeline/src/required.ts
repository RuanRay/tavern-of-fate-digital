/** 美術需求單「交付清單與優先順序」的每一項，檔名照該單規定（英文小寫加底線）。順序與表格列相同 */
import { ITEMS } from '@tavern/catalog';

const ROLES = ['knight', 'ranger', 'merchant', 'gambler', 'priest', 'bard'];
const each = (prefix: string, names: string[]) => names.map((n) => `${prefix}_${n}`);
const words = (s: string) => s.split(' ');

export const REQUIRED_ROWS: string[][] = [
  [...each('token', ROLES), ...each('token', ROLES).map((id) => `${id}_ghost`)],
  [
    ...words('frame_panel_l frame_panel_m frame_parch_m frame_chip_s frame_active'),
    ...words('btn_primary btn_secondary btn_ghost').flatMap((b) =>
      each(b, words('normal pressed disabled waiting')),
    ),
  ],
  [
    ...each('icon', words('hp drunk crystal soul_fire tavern item major relic')),
    ...each('icon', words('expand collapse back close lock online offline gear timer swap')),
  ],
  [
    ...ITEMS.map((i) => `art_${i.templateId.toLowerCase()}`),
    'template_item_card',
    'template_item_mini',
  ],
  each(
    'status',
    words('dying blackout ghost reviving paused alliance rumor escort checkpoint duel_guard'),
  ),
  words('dice_d4 dice_d8 dice_d12'),
  [
    ...each(
      'zodiac',
      words(
        'aries taurus gemini cancer leo virgo libra scorpio sagittarius capricorn aquarius pisces',
      ),
    ),
    'tarot_back',
    ...words('relic_pope_twin_keys relic_morningstar_chalice relic_starshard_crown'),
  ],
  ['template_role_card', ...each('figure', ROLES)],
];
