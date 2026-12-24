<script setup lang="ts">
/** 暫停遮罩（規格書 §13.8）：模態對話框擋住所有操作；房主可繼續，暫停中仍可換機接管 */
import { onMounted, ref } from 'vue';
import type { PlayerPublic } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';
import HostTakeover from './HostTakeover.vue';

defineProps<{ isHost: boolean; players: PlayerPublic[]; myId: string }>();
const dialog = ref<HTMLDialogElement>();
const error = ref('');
/** Esc 或返回鍵不能關掉 */
const open = () => dialog.value?.showModal();
onMounted(open);
async function resume() {
  error.value = (await send('C2S_HOST_PAUSE', { paused: false })) ?? '';
}
</script>

<template>
  <dialog ref="dialog" class="sheet" :aria-label="t.paused" @cancel.prevent @close="open">
    <h2 class="text-warn text-center text-2xl font-bold">{{ t.paused }}</h2>
    <p class="text-muted text-center">{{ t.pausedHint }}</p>
    <template v-if="isHost">
      <button class="btn-gem" @click="resume">{{ t.resume }}</button>
      <p v-if="error" role="alert" class="text-danger text-center">{{ error }}</p>
      <HostTakeover :players="players" :my-id="myId" />
    </template>
  </dialog>
</template>
