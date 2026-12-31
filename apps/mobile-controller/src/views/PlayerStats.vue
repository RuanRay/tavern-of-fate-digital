<script setup lang="ts">
/** 一行小數值：生命、醉意（要時才放）、晶石；亡魂只有晶石 */
import type { PlayerPublic } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import AppIcon from './AppIcon.vue';

defineProps<{ player: PlayerPublic; drunk?: boolean }>();
</script>

<template>
  <span class="flex flex-none gap-2.5 text-sm tabular-nums">
    <template v-if="!player.isGhost">
      <span class="flex items-center gap-1">
        <AppIcon name="heart" :size="15" class="text-gold" />
        <span class="sr-only">{{ t.statHp }}</span>{{ player.hp }}
      </span>
      <span v-if="drunk" class="flex items-center gap-1">
        <AppIcon name="cup" :size="15" class="text-warn" />
        <span class="sr-only">{{ t.statDrunk }}</span>{{ player.drunk }}
      </span>
    </template>
    <span class="text-crystal flex items-center gap-1">
      <AppIcon name="gem" :size="15" />
      <span class="sr-only">{{ t.statCrystal }}</span>{{ player.crystals }}
    </span>
  </span>
</template>
