/** 角色總表。新增角色時在這裡登記；少登記一個會編譯失敗（Record<RoleId, …>） */
import { registerRoles } from '../role-def.ts';
import { BARD } from './bard.ts';
import { GAMBLER } from './gambler.ts';
import { MERCHANT } from './merchant.ts';
import { PRIEST } from './priest.ts';
import { RANGER } from './ranger.ts';
import { TEMPLAR } from './templar.ts';

registerRoles({ TEMPLAR, RANGER, MERCHANT, GAMBLER, PRIEST, BARD });
