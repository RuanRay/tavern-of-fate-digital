<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';

/** 從底部升起的面板；右上角固定有「收起」（UI 規範第 5 節）。焦點與返回鍵由原生 dialog 處理 */
defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
</script>

<template>
  <dialog ref="dialog" class="sheet" :aria-label="title" @close="emit('close')">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-focus text-xl font-bold">{{ title }}</h2>
      <button class="btn" @click="dialog?.close()">{{ t.closeSheet }}</button>
    </div>
    <slot />
  </dialog>
</template>
