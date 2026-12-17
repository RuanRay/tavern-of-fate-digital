<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { MINIGAMES } from '@tavern/catalog';
import { HouseRulesConfigSchema, type HouseRulesConfig } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';

const props = defineProps<{ rules: HouseRulesConfig }>();
const emit = defineEmits<{ close: [] }>();

type GameKey = NonNullable<HouseRulesConfig['disabledMinigames']>[number];
const rows = reactive(
  MINIGAMES.map((m) => {
    const key = String(m.id) as GameKey;
    const custom = props.rules.customMinigames?.[key];
    return {
      key,
      name: m.name,
      rules: m.rules,
      on: !props.rules.disabledMinigames?.includes(key),
      title: custom?.title ?? '',
      description: custom?.description ?? '',
    };
  }),
);
const draft = computed<HouseRulesConfig>(() => ({
  ...props.rules,
  disabledMinigames: rows.filter((r) => !r.on).map((r) => r.key),
  // 名稱與玩法都清空＝用回原版
  customMinigames: Object.fromEntries(
    rows
      .filter((r) => r.title.trim() || r.description.trim())
      .map((r) => [r.key, { title: r.title, description: r.description }]),
  ),
}));
/** 用通訊合約檢查，不在手機另寫規則 */
const problem = computed(() => {
  const issue = HouseRulesConfigSchema.safeParse(draft.value).error?.issues[0];
  if (!issue) return '';
  return issue.path[0] === 'disabledMinigames' ? t.tooFewGames : t.badCustomGame;
});

const error = ref('');
const busy = ref(false);
async function save() {
  busy.value = true;
  const failed = await send('C2S_HOST_UPDATE_LOBBY', { houseRules: draft.value });
  busy.value = false;
  error.value = failed ?? '';
  if (!failed) emit('close');
}
</script>

<template>
  <main class="page">
    <h2 class="title">{{ t.minigames }}</h2>
    <p class="text-muted text-center text-sm">{{ t.minigamesNote }}</p>
    <ul>
      <li
        v-for="r in rows"
        :key="r.key"
        class="border-panel flex flex-wrap items-center border-b py-1"
      >
        <label class="flex min-h-11 flex-1 items-center gap-1">
          <input v-model="r.on" type="checkbox" class="check" />
          <span :class="{ 'text-muted line-through': !r.on }">{{ r.title.trim() || r.name }}</span>
        </label>
        <details class="text-sm open:w-full">
          <summary class="text-muted flex min-h-11 items-center">{{ t.editText }}</summary>
          <p class="text-soft mb-2 leading-6">{{ t.original(r.name, r.rules) }}</p>
          <input
            v-model="r.title"
            class="field w-full px-4"
            maxlength="20"
            :placeholder="t.customTitle"
            :aria-label="t.customTitle"
          />
          <textarea
            v-model="r.description"
            class="field my-2 w-full p-4"
            maxlength="200"
            :placeholder="t.customText"
            :aria-label="t.customText"
          />
        </details>
      </li>
    </ul>
    <div class="actions">
      <button class="btn-gem" :disabled="problem !== '' || busy" @click="save">{{ t.save }}</button>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <p v-else-if="problem" class="text-warn">{{ problem }}</p>
      <button class="btn" @click="emit('close')">{{ t.discard }}</button>
    </div>
  </main>
</template>
