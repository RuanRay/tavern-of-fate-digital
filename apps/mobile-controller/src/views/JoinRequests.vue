<script setup lang="ts">
/** 房主：中途加入的申請與插入位置（規格書 §13.11） */
import { computed, reactive, ref } from 'vue';
import type { PrivateView, PlayerPublic } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';
import SheetPanel from './SheetPanel.vue';

const props = defineProps<{
  requests: NonNullable<PrivateView['host']>['joinRequests'];
  players: PlayerPublic[];
}>();
const open = ref(false);
const error = ref('');
const seated = computed(() => [...props.players].sort((a, b) => a.seatIndex - b.seatIndex));
/** 沒選過就排最後（起始玩家之前），和伺服器預設相同 */
const last = computed(() => seated.value.at(-1)?.id ?? '');
const after = reactive<Record<string, string>>({});

async function answer(requestId: string, approve: boolean) {
  const insertAfterPlayerId = after[requestId] ?? last.value;
  error.value =
    (await send('C2S_HOST_ANSWER_JOIN', {
      requestId,
      approve,
      ...(approve ? { insertAfterPlayerId } : {}),
    })) ?? '';
}
</script>

<template>
  <button class="btn text-focus my-2" @click="open = true">
    {{ t.joinRequests(requests.length) }}
  </button>
  <SheetPanel v-if="open" :title="t.joinRequestsTitle" @close="open = false">
    <section v-for="r in requests" :key="r.requestId" class="flex flex-col gap-2">
      <p class="text-lg">{{ r.nickname }}</p>
      <label class="text-muted flex flex-col gap-2 text-sm">
        {{ t.insertAfter }}
        <select
          class="field text-parchment w-full px-4"
          :value="after[r.requestId] ?? last"
          @change="after[r.requestId] = ($event.target as HTMLSelectElement).value"
        >
          <option v-for="p in seated" :key="p.id" :value="p.id">
            {{ p.id === last ? t.insertLast(p.nickname) : p.nickname }}
          </option>
        </select>
      </label>
      <div class="flex gap-2">
        <button class="btn flex-1" @click="answer(r.requestId, false)">{{ t.reject }}</button>
        <button class="btn text-focus flex-1" @click="answer(r.requestId, true)">
          {{ t.approve }}
        </button>
      </div>
    </section>
    <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
  </SheetPanel>
</template>
