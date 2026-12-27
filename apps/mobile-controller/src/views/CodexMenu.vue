<script setup lang="ts">
/** 規則速查、卡牌圖鑑（MOB-06）：分類收合用原生 details */
import { ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { CARD_SECTIONS, RULE_SECTIONS, type CodexSection } from '../codex.ts';
import SheetPanel from './SheetPanel.vue';

const BOOKS = [
  { title: t.codexRules, sections: RULE_SECTIONS },
  { title: t.codexCards, sections: CARD_SECTIONS },
];
const open = ref<{ title: string; sections: CodexSection[] } | null>(null);
</script>

<template>
  <div class="flex gap-2">
    <button v-for="b in BOOKS" :key="b.title" class="btn flex-1" @click="open = b">
      {{ b.title }}
    </button>
  </div>
  <SheetPanel v-if="open" :title="open.title" @close="open = null">
    <details v-for="s in open.sections" :key="s.key">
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
