<script setup lang="ts">
import { computed } from 'vue';
import { CONSTELLATION_BY_ID, RELIC_BY_ID } from '@tavern/catalog';
import type { LogEntry, PlayerPublic, PublicGameView } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import AppIcon from './AppIcon.vue';
import CodexMenu from './CodexMenu.vue';
import LogList from './LogList.vue';
import PlayerStats from './PlayerStats.vue';
import RolePortrait from './RolePortrait.vue';

const props = defineProps<{
  game: PublicGameView;
  me: PlayerPublic;
  publicLog: LogEntry[];
  privateLog: LogEntry[];
}>();
const others = computed(() => props.game.players.filter((p) => p.id !== props.me.id));
const star = computed(() => CONSTELLATION_BY_ID[props.game.constellation.active]);
const latest = computed(() => props.publicLog.at(-1)?.text ?? '');
/** 聖物與伺服器給的狀態標籤 */
const tags = (p: PlayerPublic) =>
  [
    p.isGhost ? t.ghostFire(p.soulFire) : '',
    p.relic ? RELIC_BY_ID[p.relic.relicId].name : '',
    ...p.statuses.map((s) => s.label),
    p.bot ? t.bot : '',
    p.connected ? '' : t.offline,
  ]
    .filter(Boolean)
    .join('・');
</script>

<template>
  <div class="flex flex-col gap-2 py-4">
    <h2 class="title title-sm">{{ t.otherPlayers }}</h2>
    <ul>
      <li v-for="p in others" :key="p.id" class="row">
        <RolePortrait v-if="p.roleId" :role-id="p.roleId" class="size-9" />
        <span class="min-w-0 flex-1 leading-5 font-bold break-words">
          {{ t.seatName(p.seatIndex + 1, p.nickname) }}
          <span
            v-if="tags(p)"
            class="block text-sm font-normal"
            :class="p.isGhost ? 'text-ghost' : 'text-soft'"
          >
            {{ tags(p) }}
          </span>
        </span>
        <PlayerStats :player="p" drunk />
      </li>
    </ul>

    <h2 class="title title-sm mt-3">{{ t.lookupTitle }}</h2>
    <div>
      <CodexMenu />
      <p class="row justify-between">
        {{ t.decksLeft }}
        <span class="text-soft text-sm">
          {{ t.decks(game.deckCounts.item, game.deckCounts.minor, game.deckCounts.major) }}
        </span>
      </p>
      <details class="fold">
        <summary class="row cursor-pointer justify-between">
          {{ t.constellation }}
          <span class="text-soft flex items-center gap-1.5 text-sm">
            {{ star.name }}<AppIcon name="next" :size="18" />
          </span>
        </summary>
        <p class="note my-2">{{ t.positive }}{{ star.positive.text }}</p>
        <p class="note my-2">{{ t.negative }}{{ star.negative.text }}</p>
      </details>
      <!-- 紀錄預設展開：最常看的就是剛才發生了什麼 -->
      <details class="fold" open>
        <summary class="row cursor-pointer justify-between">
          <span class="flex-none">{{ t.log }}</span>
          <span class="text-soft flex min-w-0 items-center gap-1.5 text-sm">
            <span v-if="latest" class="truncate">{{ t.latest(latest) }}</span>
            <AppIcon name="next" :size="18" />
          </span>
        </summary>
        <LogList :public-log="publicLog" :private-log="privateLog" />
      </details>
    </div>
  </div>
</template>

<style scoped>
.fold[open] > summary svg {
  rotate: 90deg;
}
</style>
