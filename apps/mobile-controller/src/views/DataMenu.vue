<script setup lang="ts">
/** 大廳與遊戲選單共用的入口：我的戰績（所有人）、存檔管理（房主） */
import { ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import RecordsPanel from './RecordsPanel.vue';
import SavesPanel from './SavesPanel.vue';
import SheetPanel from './SheetPanel.vue';

defineProps<{ isHost: boolean }>();
const open = ref<'records' | 'saves' | null>(null);
</script>

<template>
  <button class="menu-row" @click="open = 'records'">{{ t.myRecords }}</button>
  <button v-if="isHost" class="menu-row" @click="open = 'saves'">{{ t.saves }}</button>
  <SheetPanel v-if="open" :title="open === 'records' ? t.myRecords : t.saves" @close="open = null">
    <RecordsPanel v-if="open === 'records'" :is-host="isHost" />
    <SavesPanel v-else />
  </SheetPanel>
</template>
