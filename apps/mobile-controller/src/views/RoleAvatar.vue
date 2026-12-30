<script setup lang="ts">
import { avatarArt } from '@tavern/ui-tokens';

/** 蓋在角色圓框上的頭像；沒有圖檔時隱藏，露出底下的角色首字 */
defineProps<{ roleId: string }>();
const hide = (e: Event) => ((e.target as HTMLImageElement).hidden = true);
</script>

<template>
  <img
    :key="roleId"
    :src="`/screen/assets/${avatarArt(roleId)}`"
    alt=""
    draggable="false"
    class="pointer-events-none absolute inset-0 size-full rounded-full object-cover select-none"
    @error="hide"
  />
</template>
