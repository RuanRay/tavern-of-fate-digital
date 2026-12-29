<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';

/** 防窺：點一下看、再點蓋回去。不用按住，單手才能邊看邊選（取代任務 P2-10 A1 的按住） */
const show = defineModel<boolean>({ required: true });
const hide = () => (show.value = false);
/** 切到別的 App 或鎖屏時蓋回去 */
onMounted(() => document.addEventListener('visibilitychange', hide));
onBeforeUnmount(() => document.removeEventListener('visibilitychange', hide));
</script>

<template>
  <button class="peek" :aria-pressed="show" @click="show = !show">
    {{ show ? t.tapToHide : t.tapToPeek }}
    <span class="text-muted block text-sm">{{ t.peekWarning }}</span>
  </button>
</template>
