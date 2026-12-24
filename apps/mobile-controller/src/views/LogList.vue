<script setup lang="ts">
/** 紀錄（規格書 §12.6）：公開與本人私有事件依序號合併，最新在上，點一筆展開卡面原文 */
import { computed, nextTick, ref, watch } from 'vue';
import {
  CONSTELLATION_BY_ID,
  ITEM_BY_ID,
  MAJOR_BY_ID,
  MINOR_BY_ID,
  RELIC_BY_ID,
} from '@tavern/catalog';
import type { LogEntry } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';

const KEEP = 50;
const props = defineProps<{ publicLog: LogEntry[]; privateLog: LogEntry[] }>();
const entries = computed(() =>
  [
    ...props.publicLog.map((e) => ({ ...e, mine: false, key: `p${e.seq}` })),
    ...props.privateLog.map((e) => ({ ...e, mine: true, key: `m${e.seq}` })),
  ]
    .sort((a, b) => b.seq - a.seq)
    .slice(0, KEEP),
);
const TONE = { INFO: '', GOOD: 'text-ready', BAD: 'text-danger' };

function cardText(card: NonNullable<LogEntry['card']>): string {
  const id = card.templateId;
  // 查不到代號（例如舊版存檔）就只顯示紀錄文字，不讓畫面壞掉
  if (card.kind === 'ITEM') return ITEM_BY_ID[id]?.text ?? '';
  if (card.kind === 'RELIC') return RELIC_BY_ID[id as keyof typeof RELIC_BY_ID]?.holdEffect ?? '';
  if (card.kind === 'CONSTELLATION') {
    const star = CONSTELLATION_BY_ID[id as keyof typeof CONSTELLATION_BY_ID];
    return star ? `${t.positive}${star.positive.text} ${t.negative}${star.negative.text}` : '';
  }
  const tarot = (card.kind === 'MINOR' ? MINOR_BY_ID : MAJOR_BY_ID)[id];
  const face = tarot?.[card.orientation === 'REVERSED' ? 'reversed' : 'upright'];
  return face ? t.named(face.name, face.text) : '';
}

/** 往下看舊紀錄時有新紀錄進來：補回高度差，畫面不跳（最上面時讓新紀錄直接出現） */
const box = ref<HTMLUListElement>();
watch(entries, async () => {
  const el = box.value;
  const first = el?.firstElementChild as HTMLElement | null | undefined;
  if (!el || !first || el.scrollTop === 0) return;
  const top = first.offsetTop;
  await nextTick();
  el.scrollTop += first.offsetTop - top;
});
</script>

<template>
  <p v-if="!entries.length" class="text-muted text-center text-sm">{{ t.logEmpty }}</p>
  <ul v-else ref="box" class="log relative max-h-80 overflow-y-auto" data-testid="log">
    <li v-for="e in entries" :key="e.key" class="border-panel border-b text-sm leading-6">
      <component :is="e.card ? 'details' : 'div'">
        <component :is="e.card ? 'summary' : 'p'" class="flex min-h-11 items-center gap-2 py-1">
          <span class="flex-1" :class="TONE[e.tone]">{{ e.text }}</span>
          <span v-if="e.mine" class="text-gold flex-none">{{ t.onlyYou }}</span>
          <span v-if="e.card" class="text-muted flex-none" aria-hidden="true">▾</span>
        </component>
        <p v-if="e.card" class="text-muted pb-2">{{ cardText(e.card) }}</p>
      </component>
    </li>
  </ul>
</template>

<style scoped>
/* 捲動位置由上面的 watch 維持；關掉瀏覽器自己的錨定，避免補兩次（Safari 沒有錨定） */
.log {
  overflow-anchor: none;
}
</style>
