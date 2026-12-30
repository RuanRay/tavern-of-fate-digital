<script setup lang="ts">
import { computed } from 'vue';
import { CONSTELLATION_BY_ID, RELIC_BY_ID, ROLE_BY_ID } from '@tavern/catalog';
import type { LogEntry, PlayerPublic, PublicGameView } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { initial, roleFrame } from '../placeholders.ts';
import RoleAvatar from './RoleAvatar.vue';
import CodexMenu from './CodexMenu.vue';
import LogList from './LogList.vue';

const props = defineProps<{
  game: PublicGameView;
  me: PlayerPublic;
  publicLog: LogEntry[];
  privateLog: LogEntry[];
}>();
const others = computed(() => props.game.players.filter((p) => p.id !== props.me.id));
const star = computed(() => CONSTELLATION_BY_ID[props.game.constellation.active]);
const role = computed(() => (props.me.roleId ? ROLE_BY_ID[props.me.roleId] : null));
/** 角色、聖物與伺服器給的狀態標籤 */
const tags = (p: PlayerPublic) =>
  [
    p.roleId ? ROLE_BY_ID[p.roleId].name : '',
    p.isGhost ? t.ghost : '',
    p.relic ? RELIC_BY_ID[p.relic.relicId].name : '',
    ...p.statuses.map((s) => s.label),
    p.bot ? t.bot : '',
    p.connected ? '' : t.offline,
  ]
    .filter(Boolean)
    .join('・');
</script>

<template>
  <div class="flex flex-col gap-4 py-4">
    <h2 class="title title-sm">{{ t.otherPlayers }}</h2>
    <ul>
      <li v-for="p in others" :key="p.id" class="row">
        <span
          v-if="p.roleId"
          class="avatar size-10"
          :style="roleFrame(p.roleId)"
          aria-hidden="true"
        >
          {{ initial(ROLE_BY_ID[p.roleId].name) }}
          <RoleAvatar :role-id="p.roleId" />
        </span>
        <span class="min-w-0 flex-1 break-words">
          {{ t.seatName(p.seatIndex + 1, p.nickname) }}
          <span class="text-muted block text-sm">{{ tags(p) }}</span>
        </span>
        <span class="text-soft flex-none text-right text-sm">
          <template v-if="p.isGhost">{{ t.stat(t.soulFire, p.soulFire) }}</template>
          <template v-else>
            {{ t.stat(t.statHp, p.hp) }}・{{ t.stat(t.statDrunk, p.drunk) }}
          </template>
          <span class="block">{{ t.stat(t.statCrystal, p.crystals) }}</span>
        </span>
      </li>
    </ul>

    <h2 class="title title-sm">{{ t.constellation(star.name) }}</h2>
    <p class="note">{{ t.positive }}{{ star.positive.text }}</p>
    <p class="note">{{ t.negative }}{{ star.negative.text }}</p>

    <template v-if="role">
      <h2 class="title title-sm">{{ t.myRole }}</h2>
      <p class="note">{{ t.named(role.talent.name, role.talent.text) }}</p>
      <p class="note">
        {{ t.named(role.skill.name, role.skill.text) }}
        <span class="text-muted block text-sm">
          {{ me.skillUsedThisLap ? t.skillUsed : t.skillReady }}
        </span>
      </p>
    </template>
    <CodexMenu />

    <h2 class="title title-sm">{{ t.log }}</h2>
    <LogList :public-log="publicLog" :private-log="privateLog" />

    <p class="text-muted text-center text-sm">
      {{ t.decks(game.deckCounts.item, game.deckCounts.minor, game.deckCounts.major) }}
    </p>
  </div>
</template>
