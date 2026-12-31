<script setup lang="ts">
/** 房主選單：暫停、提前結束（規格書 §13.8、§13.9） */
import { ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';

const CONFIRM = 'END';
const emit = defineEmits<{ done: [] }>();
const typed = ref('');
const error = ref('');
async function pause() {
  error.value = (await send('C2S_HOST_PAUSE', { paused: true })) ?? '';
  if (!error.value) emit('done');
}
async function end() {
  error.value = (await send('C2S_HOST_END_GAME', { confirm: CONFIRM })) ?? '';
  if (!error.value) emit('done');
}
</script>

<template>
  <section class="flex flex-col gap-2">
    <button class="menu-row" @click="pause">{{ t.pause }}</button>
    <label for="end-game" class="text-muted text-sm">{{ t.endGameHint(CONFIRM) }}</label>
    <input id="end-game" v-model="typed" class="field w-full px-4" autocomplete="off" />
    <button class="btn text-danger" :disabled="typed !== CONFIRM" @click="end">
      {{ t.endGame }}
    </button>
    <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
  </section>
</template>
