<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { playIn } from '../sound.ts';

/** 高代價操作：按滿 0.6 秒才送出（規格書 §12.2），按住時有進度條 */
const HOLD_MS = 600;
defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ confirm: [] }>();
const holding = ref(false);
const root = ref<HTMLButtonElement | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

function cancel() {
  clearTimeout(timer);
  holding.value = false;
}
function begin() {
  cancel();
  holding.value = true;
  timer = setTimeout(() => {
    cancel();
    playIn(root.value, 'p_hold');
    emit('confirm');
  }, HOLD_MS);
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  if (!e.repeat) begin();
}
onBeforeUnmount(cancel);
</script>

<template>
  <button
    ref="root"
    class="hold"
    :class="{ holding }"
    :style="{ '--hold': `${HOLD_MS}ms` }"
    :disabled="disabled"
    @pointerdown="begin"
    @pointerup="cancel"
    @pointerleave="cancel"
    @pointercancel="cancel"
    @keydown="onKey"
    @keyup="cancel"
    @blur="cancel"
    @contextmenu.prevent
  >
    <slot />
    <span class="block text-sm font-normal">{{ t.holdHint }}</span>
  </button>
</template>
