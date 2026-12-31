<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import AppIcon from './AppIcon.vue';

/** 從底部升起的面板；右上角固定有「收起」（UI 規範第 5 節）。焦點與返回鍵由原生 dialog 處理 */
defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
</script>

<template>
  <dialog ref="dialog" class="sheet" :aria-label="title" @close="emit('close')">
    <div class="flex items-center">
      <h2 class="title ml-11 flex-1">{{ title }}</h2>
      <button class="icon-btn" :aria-label="t.closeSheet" @click="dialog?.close()">
        <AppIcon name="close" :size="22" />
      </button>
    </div>
    <slot />
  </dialog>
</template>
