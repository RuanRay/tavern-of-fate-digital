<script setup lang="ts">
/** 等待時直接調整反應道具的偏好（示意圖 Phone-Wait）；選中哪個以伺服器回傳為準 */
import { computed, ref } from 'vue';
import { itemTemplate } from '@tavern/catalog';
import type { PrivateView } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net } from '../connection.ts';
import { prefChoices, setPref } from '../prefs.ts';
import CardArt from './CardArt.vue';

const props = defineProps<{ me: PrivateView; disabled: boolean }>();
/** 偏好跟著道具種類走，同一種只列一次 */
const cards = computed(() =>
  [...new Set(props.me.items.map((i) => i.templateId))]
    .map((id) => ({ id, name: itemTemplate(id).name, timing: itemTemplate(id).timing }))
    .filter((c) => c.timing === 'REACTION'),
);
const error = ref('');
async function change(id: string, e: Event) {
  const el = e.target as HTMLSelectElement;
  const pref = prefChoices(id, 'REACTION').find((o) => o === el.value);
  el.value = props.me.reactionPrefs[id] ?? '';
  if (pref) error.value = (await setPref(id, pref)) ?? '';
}
</script>

<template>
  <section v-if="cards.length">
    <h3 class="title title-sm">{{ t.reactionTitle }}</h3>
    <ul class="mt-2">
      <li v-for="c in cards" :key="c.id" class="row thumb">
        <span class="w-8 flex-none"><CardArt :id="c.id" /></span>
        <label :for="`pref-${c.id}`" class="min-w-0 flex-1">{{ c.name }}</label>
        <select
          :id="`pref-${c.id}`"
          class="h-11 bg-transparent text-right"
          :class="me.reactionPrefs[c.id] === 'ASK' ? 'text-focus' : 'text-soft'"
          :value="me.reactionPrefs[c.id] ?? ''"
          :disabled="disabled || net.conn !== 'connected'"
          @change="change(c.id, $event)"
        >
          <option value="" disabled>{{ t.prefUnset }}</option>
          <option v-for="o in prefChoices(c.id, 'REACTION')" :key="o" :value="o">
            {{ t.prefOption[o] }}
          </option>
        </select>
      </li>
    </ul>
    <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
    <p class="text-muted mt-2 text-sm leading-6">{{ t.reactionNote }}</p>
  </section>
</template>

<style scoped>
option {
  background: var(--color-stage);
}
</style>
