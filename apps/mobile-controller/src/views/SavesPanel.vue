<script setup lang="ts">
/** 房主的存檔管理（規格書 §13.7）：單筆或多筆刪除、保留天數 */
import { onMounted, ref } from 'vue';
import type { SaveSummary } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';

const RETENTION = [30, 90, 180, null] as const;

const picked = ref<string[]>([]);
const confirming = ref(false);
const error = ref('');
const date = (ms: number) => new Date(ms).toLocaleString('zh-TW', { hour12: false });
const state = (s: SaveSummary) => {
  if (s.status !== 'OK') return s.reason ?? t.saveUnreadable;
  if (s.active) return t.saveActive;
  return s.finished ? t.saveFinished : t.saveUnfinished;
};
const progress = (s: SaveSummary) => [
  ...(s.playedMs === undefined ? [] : [t.played(s.playedMs)]),
  ...(s.moon ? [t.moon(s.moon.position, s.moon.max)] : []),
];

onMounted(async () => {
  net.saves = null;
  error.value = (await send('C2S_HOST_LIST_SAVES', {})) ?? '';
});
async function remove() {
  confirming.value = false;
  error.value = (await send('C2S_HOST_DELETE_SAVE', { saveIds: picked.value })) ?? '';
  if (!error.value) picked.value = [];
}
async function keep(days: (typeof RETENTION)[number]) {
  error.value = (await send('C2S_HOST_SET_RETENTION', { days })) ?? '';
}
</script>

<template>
  <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
  <template v-if="net.saves">
    <div role="group" :aria-label="t.retention" class="text-sm">
      <p class="text-muted mb-2">{{ t.retention }}</p>
      <div class="segments">
        <button
          v-for="d in RETENTION"
          :key="String(d)"
          :aria-pressed="net.saves.retentionDays === d"
          @click="keep(d)"
        >
          {{ d === null ? t.forever : t.days(d) }}
        </button>
      </div>
    </div>

    <p v-if="!net.saves.saves.length" class="text-muted text-center">{{ t.noSaves }}</p>
    <ul>
      <li v-for="s in net.saves.saves" :key="s.saveId" class="row">
        <label class="flex min-h-11 flex-1 items-center gap-3 text-sm">
          <input
            v-model="picked"
            type="checkbox"
            class="size-5"
            :value="s.saveId"
            :disabled="s.active"
          />
          <span class="min-w-0 flex-1">
            <span class="block break-words">{{ t.names(s.nicknames) || s.saveId }}</span>
            <span class="text-muted block">
              {{
                s.status === 'OK'
                  ? t.dotted([date(s.savedAt), t.round(s.round), ...progress(s), state(s)])
                  : state(s)
              }}
            </span>
            <span v-if="s.active" class="text-warn block">{{ t.saveActiveReason }}</span>
          </span>
        </label>
      </li>
    </ul>

    <button
      v-if="!confirming"
      class="btn text-danger"
      :disabled="!picked.length"
      @click="confirming = true"
    >
      {{ t.deleteSaves(picked.length) }}
    </button>
    <template v-else>
      <p class="text-warn text-sm">{{ t.deleteSavesConfirm(picked.length) }}</p>
      <div class="flex gap-2">
        <button class="btn flex-1" @click="confirming = false">{{ t.cancel }}</button>
        <button class="btn text-danger flex-1" @click="remove">{{ t.confirm }}</button>
      </div>
    </template>
  </template>
</template>
