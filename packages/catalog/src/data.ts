/** 載入並校驗卡表（規格書 §9.6）。校驗失敗時在載入當下拋錯，不讓錯的卡表進入遊戲。 */
import { z } from 'zod';
import rolesJson from '../data/roles.source.json' with { type: 'json' };
import constellationsJson from '../data/constellations.source.json' with { type: 'json' };
import minorJson from '../data/minor.source.json' with { type: 'json' };
import majorJson from '../data/major.source.json' with { type: 'json' };
import itemsJson from '../data/items.source.json' with { type: 'json' };
import relicsJson from '../data/relics.source.json' with { type: 'json' };
import minigamesJson from '../data/minigames.source.json' with { type: 'json' };
import boardJson from '../data/board-classic-28.source.json' with { type: 'json' };
import {
  BoardSchema,
  ConstellationSchema,
  ItemSchema,
  MajorTarotSchema,
  MinigameSchema,
  MinorTarotSchema,
  RelicSchema,
  RoleSchema,
} from './schema.ts';

export const ROLES = z.array(RoleSchema).length(6).parse(rolesJson);
export const CONSTELLATIONS = z.array(ConstellationSchema).length(12).parse(constellationsJson);
export const MINOR_TAROT = z.array(MinorTarotSchema).length(56).parse(minorJson);
export const MAJOR_TAROT = z.array(MajorTarotSchema).length(22).parse(majorJson);
export const ITEMS = z.array(ItemSchema).length(42).parse(itemsJson);
export const RELICS = z.array(RelicSchema).length(3).parse(relicsJson);
export const MINIGAMES = z.array(MinigameSchema).length(8).parse(minigamesJson);
export const BOARD = BoardSchema.parse(boardJson);
