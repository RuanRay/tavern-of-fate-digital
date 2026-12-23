<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemTiming } from '@tavern/catalog';
import type { ReactionPref } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';

/** 道具偏好（規格書 §6.3、§6.7）；選中哪個一律以伺服器回傳為準 */
const props = defineProps<{
  templateId: string;
  timing: ItemTiming;
  value: ReactionPref | undefined;
  disabled: boolean;
}>();

/** 這幾張要挑時機：引擎把「自動使用」當成詢問，所以不提供 */
const NO_AUTO = ['ITEM_07_AMULET_DIE', 'ITEM_21_SMOKE_BOMB', 'ITEM_31_GUARDIAN_RUNE'];
const reaction = computed(() => props.timing === 'REACTION');
/** 骰子道具要看點數才知道值不值得用，沒有自動使用 */
const choices = computed<ReactionPref[]>(() =>
  reaction.value && !NO_AUTO.includes(props.templateId)
    ? ['AUTO_USE', 'NEVER', 'ASK']
    : ['NEVER', 'ASK'],
);
const error = ref('');
async function set(pref: ReactionPref) {
  error.value =
    (await send('C2S_SET_REACTION_PREFS', { prefs: { [props.templateId]: pref } })) ?? '';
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
