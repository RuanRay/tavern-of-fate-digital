<script setup lang="ts">
/** 一鍵回報問題（規格書 §15.4）：填一句描述（可空白）送出 */
import { ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';

const open = ref(false);
const description = ref('');
const sent = ref(false);
const error = ref('');

function toggle() {
  open.value = !open.value;
  sent.value = false;
  error.value = '';
}
async function submit() {
  const failed = await send('C2S_BUG_REPORT', { description: description.value });
  error.value = failed ?? '';
  if (failed) return;
  sent.value = true;
  open.value = false;
  description.value = '';
}
</script>

<template>
  <button class="menu-row" :aria-expanded="open" @click="toggle">{{ t.bugReport }}</button>
  <form v-if="open" class="flex flex-col gap-2" @submit.prevent="submit">
    <label for="bug-description" class="text-sm">{{ t.bugDescribe }}</label>
    <textarea id="bug-description" v-model="description" class="field" maxlength="500" rows="3" />
    <button class="btn text-focus" type="submit">{{ t.bugSend }}</button>
  </form>
  <p v-if="sent" role="status" class="text-ready text-sm">{{ t.bugSent }}</p>
  <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
</template>
