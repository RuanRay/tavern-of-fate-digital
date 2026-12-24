<script setup lang="ts">
/** 我的戰績（規格書 §13.7）；房主另可清除全部戰績，需輸入 CLEAR */
import { computed, onMounted, ref } from 'vue';
import { ROLE_BY_ID, type RoleId } from '@tavern/catalog';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import ProfileTools from './ProfileTools.vue';

defineProps<{ isHost: boolean }>();
const CONFIRM = 'CLEAR';

const error = ref('');
const deleting = ref(false);
const typed = ref('');
const r = computed(() => net.records);
const stats = computed(() =>
  r.value
    ? [
        [t.recordGames, r.value.games],
        [t.recordWins, r.value.wins],
        [t.recordLosses, r.value.games - r.value.wins],
        [t.recordDrinks, r.value.totalDrinks],
        [t.recordDuelsWon, r.value.duelsWon],
        [t.recordDuelsLost, r.value.duelsLost],
      ]
    : [],
);
const roleName = (id: string) => ROLE_BY_ID[id as RoleId]?.name ?? id;
const date = (ms: number) => new Date(ms).toLocaleDateString('zh-TW');

async function load() {
  error.value = (await send('C2S_GET_MY_RECORDS', {})) ?? '';
}
onMounted(() => {
  net.records = null;
  void load();
});
async function remove() {
  deleting.value = false;
  error.value = (await send('C2S_DELETE_MY_RECORDS', {})) ?? '';
  if (!error.value) await load();
}
async function clearAll() {
  error.value = (await send('C2S_HOST_CLEAR_ALL_RECORDS', { confirm: CONFIRM })) ?? '';
  typed.value = '';
  if (!error.value) await load();
}
</script>

<template>
  <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
  <template v-if="r">
    <dl class="grid grid-cols-3 gap-2 text-center">
      <div v-for="[label, value] in stats" :key="label" class="bg-stage/60 py-2">
        <dt class="text-muted text-sm">{{ label }}</dt>
        <dd class="text-2xl">{{ value }}</dd>
      </div>
    </dl>
    <ul v-if="r.recent.length">
      <li v-for="g in r.recent" :key="g.gameId" class="row flex-wrap text-sm">
        <span class="flex-1">{{ t.dotted([date(g.endedAt), roleName(g.roleId)]) }}</span>
        <span>{{ t.rankOf(g.rank, g.playerCount) }}</span>
        <span class="text-muted w-full">{{ t.victory[g.victoryType] ?? g.victoryType }}</span>
      </li>
    </ul>
    <p v-else class="text-muted text-center">{{ t.noRecords }}</p>

    <template v-if="r.games > 0">
      <button v-if="!deleting" class="btn text-danger" @click="deleting = true">
        {{ t.deleteRecords }}
      </button>
      <template v-else>
        <p class="text-warn text-sm">{{ t.deleteRecordsConfirm }}</p>
        <div class="flex gap-2">
          <button class="btn flex-1" @click="deleting = false">{{ t.cancel }}</button>
          <button class="btn text-danger flex-1" @click="remove">{{ t.confirm }}</button>
        </div>
      </template>
    </template>
  </template>

  <ProfileTools :has-records="!!r" :has-pin="!!r?.hasPin" @changed="load" />

  <section v-if="isHost" class="border-line flex flex-col gap-2 border-t pt-4">
    <label for="clear-all" class="text-muted text-sm">{{ t.clearAllHint(CONFIRM) }}</label>
    <input id="clear-all" v-model="typed" class="field w-full px-4" autocomplete="off" />
    <button class="btn text-danger" :disabled="typed !== CONFIRM" @click="clearAll">
      {{ t.clearAll }}
    </button>
  </section>
</template>
