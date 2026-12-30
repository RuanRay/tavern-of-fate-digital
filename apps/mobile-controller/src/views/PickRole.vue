<script setup lang="ts">
import { computed, ref } from 'vue';
import { ROLE_BY_ID, ROLES } from '@tavern/catalog';
import type { LobbySeat, RoleId } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';
import { initial, roleFrame } from '../placeholders.ts';
import RoleAvatar from './RoleAvatar.vue';

const props = defineProps<{ seats: LobbySeat[]; myId: string }>();
const emit = defineEmits<{ close: [] }>();

const focus = ref<RoleId | null>(
  props.seats.find((s) => s.playerId === props.myId)?.pickedRole ?? null,
);
const role = computed(() => (focus.value ? ROLE_BY_ID[focus.value] : null));
/** 被別人選走的角色與那位玩家 */
const takenBy = (id: RoleId) =>
  props.seats.find((s) => s.pickedRole === id && s.playerId !== props.myId)?.nickname;

const error = ref('');
async function pick() {
  const failed = await send('C2S_PICK_ROLE', { roleId: focus.value });
  error.value = failed ?? '';
  if (!failed) emit('close');
}
</script>

<template>
  <main class="page">
    <h2 class="title">{{ t.pickTitle }}</h2>
    <p class="text-muted text-center text-sm">{{ t.pickNote }}</p>
    <div class="grid grid-cols-3 gap-2">
      <button
        v-for="r in ROLES"
        :key="r.id"
        class="role-card"
        :aria-pressed="focus === r.id"
        :disabled="takenBy(r.id) !== undefined"
        @click="focus = r.id"
      >
        <span class="avatar size-14 text-2xl" :style="roleFrame(r.id)" aria-hidden="true">
          {{ initial(r.name) }}
          <RoleAvatar :role-id="r.id" />
        </span>
        <span class="text-base">{{ r.name }}</span>
        <span v-if="takenBy(r.id)" class="break-all">{{ t.taken(takenBy(r.id) ?? '') }}</span>
        <template v-else>
          <span class="text-soft">{{ t.hp(r.hp) }}</span>
          <span class="text-soft">{{ t.crystals(r.crystalAdjust) }}</span>
        </template>
      </button>
    </div>
    <template v-if="role">
      <p class="note">{{ t.named(role.talent.name, role.talent.text) }}</p>
      <p class="note">{{ t.named(role.skill.name, role.skill.text) }}</p>
    </template>
    <div class="actions">
      <button class="btn-gem" :disabled="!focus || takenBy(focus) !== undefined" @click="pick">
        {{ role ? t.pickThis(role.name) : t.pickTitle }}
      </button>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <p v-else-if="focus && takenBy(focus)" class="text-warn">{{ t.justTaken }}</p>
      <p v-else class="text-muted">{{ focus ? t.pickHint : t.needRole }}</p>
      <button class="btn" @click="emit('close')">{{ t.backToLobby }}</button>
    </div>
  </main>
</template>
