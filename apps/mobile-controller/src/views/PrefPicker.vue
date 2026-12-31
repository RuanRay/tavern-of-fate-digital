<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemTiming } from '@tavern/catalog';
import type { ReactionPref } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { prefChoices, setPref } from '../prefs.ts';

/** 道具偏好（規格書 §6.3、§6.7）；選中哪個一律以伺服器回傳為準 */
const props = defineProps<{
  templateId: string;
  timing: ItemTiming;
  value: ReactionPref | undefined;
  disabled: boolean;
}>();

const reaction = computed(() => props.timing === 'REACTION');
const choices = computed(() => prefChoices(props.templateId, props.timing));
const error = ref('');
async function set(pref: ReactionPref) {
  error.value = (await setPref(props.templateId, pref)) ?? '';
}
</script>

<template>
  <fieldset class="flex flex-col gap-2" :disabled="disabled">
    <legend class="text-gold text-sm">
      {{ t.prefTitle }}<span v-if="!value">{{ t.prefUnset }}</span>
    </legend>
    <div class="flex gap-2 pt-2">
      <button
        v-for="c in choices"
        :key="c"
        class="choice flex-1 text-center"
        :aria-pressed="value === c"
        @click="set(c)"
      >
        {{ t.prefOption[c] }}
      </button>
    </div>
    <p class="text-muted text-sm">{{ reaction ? t.prefHintReaction : t.prefHintDice }}</p>
    <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
  </fieldset>
</template>
