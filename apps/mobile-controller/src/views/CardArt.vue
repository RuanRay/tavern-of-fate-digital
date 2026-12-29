<script setup lang="ts">
import { computed } from 'vue';
import { ART_BACK, artPath } from '@tavern/ui-tokens';

/** 卡牌圖。沒給 id 就畫牌背；圖檔由大螢幕的靜態目錄提供。旁邊一定有牌名，所以 alt 留空 */
const props = defineProps<{ id?: string | null; reversed?: boolean }>();
const src = computed(() => `/screen/assets/${props.id ? artPath(props.id) : ART_BACK.tarot}`);
const hide = (e: Event) => ((e.target as HTMLImageElement).hidden = true);
</script>

<template>
  <img
    :key="src"
    :src="src"
    alt=""
    draggable="false"
    class="card-art"
    :class="{ 'rotate-180': reversed }"
    @error="hide"
  />
</template>
