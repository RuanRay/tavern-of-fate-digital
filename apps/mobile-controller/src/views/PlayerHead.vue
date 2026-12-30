<script setup lang="ts">
/** 頂部的玩家資料：頭像、座號角色、狀態與三格數值。主畫面放自己，代理時放被代理的人 */
import { computed } from 'vue';
import { RELIC_BY_ID, ROLE_BY_ID } from '@tavern/catalog';
import type { PlayerPublic } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import AppIcon, { type IconName } from './AppIcon.vue';
import RolePortrait from './RolePortrait.vue';

const props = defineProps<{ player: PlayerPublic }>();
const subtitle = computed(() =>
  t.dotted([
    t.seat(props.player.seatIndex + 1),
    ...(props.player.roleId ? [ROLE_BY_ID[props.player.roleId].name] : []),
  ]),
);
const chips = computed(() => [
  ...(props.player.isGhost ? [t.ghost] : []),
  ...(props.player.relic ? [RELIC_BY_ID[props.player.relic.relicId].name] : []),
  ...props.player.statuses.map((s) => s.label),
]);
/** 醉意滿 5 就斷片（設計文件），分母只是標示 */
const DRUNK_MAX = 5;
const stats = computed<
  { label: string; icon: IconName; value: number; max: string; color: string; ink: string }[]
>(() => {
  const p = props.player;
  return [
    p.isGhost
      ? {
          label: t.soulFire,
          icon: 'flame',
          value: p.soulFire,
          max: '',
          color: 'text-ghost',
          ink: '',
        }
      : {
          label: t.statHp,
          icon: 'heart',
          value: p.hp,
          max: t.ofMax(p.maxHp),
          color: 'text-gold',
          ink: '',
        },
    {
      label: t.statDrunk,
      icon: 'cup',
      value: p.drunk,
      max: t.ofMax(DRUNK_MAX),
      color: 'text-warn',
      ink: '',
    },
    {
      label: t.statCrystal,
      icon: 'gem',
      value: p.crystals,
      max: '',
      color: 'text-crystal',
      ink: 'text-crystal',
    },
  ];
});
</script>

<template>
  <header class="head">
    <div class="flex items-center gap-3">
      <RolePortrait
        v-if="player.roleId"
        :role-id="player.roleId"
        class="size-13 border-3 text-2xl"
      />
      <div class="min-w-0 flex-1">
        <h1 class="flex items-center gap-2 text-[22px] leading-7 font-bold">
          <span class="min-w-0 break-words">{{ player.nickname }}</span>
          <span
            class="size-2 flex-none rounded-full"
            :class="player.connected ? 'bg-ready' : 'bg-muted'"
          />
        </h1>
        <p class="text-gold flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
          {{ subtitle }}
          <span v-for="c in chips" :key="c" class="border-gold text-focus border px-1.5">{{
            c
          }}</span>
        </p>
      </div>
      <slot />
    </div>
    <slot name="note" />
    <dl class="mt-3 grid grid-cols-3 gap-2">
      <div v-for="s in stats" :key="s.label" class="frame flex flex-col-reverse px-3 py-2">
        <dt class="text-muted text-sm">{{ s.label }}</dt>
        <dd class="flex items-center gap-1.5">
          <AppIcon :name="s.icon" :size="20" :class="s.color" />
          <span class="text-3xl leading-8 font-bold tabular-nums" :class="s.ink">{{
            s.value
          }}</span>
          <small class="text-muted text-sm">{{ s.max }}</small>
        </dd>
      </div>
    </dl>
  </header>
</template>

<style scoped>
/* 底線兩端淡出 */
.head {
  margin-inline: -16px;
  padding: 14px 16px;
  background:
    linear-gradient(90deg, transparent, var(--color-gold), transparent) bottom / 100% 1px no-repeat,
    linear-gradient(180deg, #10161c, rgb(16 22 28 / 0.7));
}
</style>
