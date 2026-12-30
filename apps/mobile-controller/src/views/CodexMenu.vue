<script setup lang="ts">
/** 規則速查、卡牌圖鑑（MOB-06）：分類收合用原生 details */
import { ref } from 'vue';
import { BOARD_INDEX } from '@tavern/catalog';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { CARD_SECTIONS, RULE_SECTIONS, TILE_SECTION, type CodexSection } from '../codex.ts';
import AppIcon from './AppIcon.vue';
import SheetPanel from './SheetPanel.vue';

const BOOKS = [
  { title: t.tileEffects, note: t.tileCount(BOARD_INDEX.size), sections: [TILE_SECTION] },
  { title: t.codexRules, note: '', sections: RULE_SECTIONS },
  { title: t.codexCards, note: '', sections: CARD_SECTIONS },
];
const open = ref<{ title: string; sections: CodexSection[] } | null>(null);
</script>

<template>
  <button v-for="b in BOOKS" :key="b.title" class="row w-full justify-between" @click="open = b">
    {{ b.title }}
    <span class="text-soft flex items-center gap-1.5 text-sm">
      {{ b.note }}<AppIcon name="next" :size="18" />
    </span>
  </button>
  <SheetPanel v-if="open" :title="open.title" @close="open = null">
    <details v-for="s in open.sections" :key="s.key" :open="open.sections.length === 1">
      <summary class="row cursor-pointer">
        {{ t.codexSection(t.codexSections[s.key], s.entries.length) }}
      </summary>
      <div v-for="e in s.entries" :key="e.name" class="note mb-2">
        <h3 class="text-gold">{{ e.name }}</h3>
        <p v-if="e.meta" class="text-muted text-sm">{{ e.meta }}</p>
        <p v-for="(x, i) in e.texts" :key="i">
          <span v-if="x.label" class="text-soft block text-sm">{{ x.label }}</span>
          {{ x.text }}
        </p>
      </div>
    </details>
  </SheetPanel>
</template>
