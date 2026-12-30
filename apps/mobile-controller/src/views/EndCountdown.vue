<script setup lang="ts">
/** 提前結束的 10 秒倒數（規格書 §13.9）：房主用模態對話框確保按得到取消 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';

const props = defineProps<{ endsAt: number; isHost: boolean }>();
const dialog = ref<HTMLDialogElement>();
const error = ref('');
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 250);
onBeforeUnmount(() => clearInterval(timer));
onMounted(() => dialog.value?.showModal());
const left = computed(() =>
  Math.max(0, Math.ceil((props.endsAt - now.value - net.clockOffset) / 1000)),
);
async function cancel() {
  error.value = (await send('C2S_HOST_END_GAME', { cancel: true })) ?? '';
}
</script>

<template>
  <dialog v-if="isHost" ref="dialog" class="sheet" :aria-label="t.endGame" @cancel.prevent>
    <p role="status" class="text-warn text-center text-xl">{{ t.endingSoon(left) }}</p>
    <button class="btn-out self-center" @click="cancel">{{ t.cancelEnd }}</button>
    <p v-if="error" role="alert" class="text-danger text-center">{{ error }}</p>
  </dialog>
  <p v-else role="status" class="summary text-warn">{{ t.endingSoon(left) }}</p>
</template>
