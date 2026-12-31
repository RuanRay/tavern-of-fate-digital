<script setup lang="ts">
import { computed, ref } from 'vue';
import { ROLE_BY_ID } from '@tavern/catalog';
import type { PlayerPublic, RoleId } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import RolePortrait from './RolePortrait.vue';

const props = defineProps<{ player: PlayerPublic; roleId: RoleId; picked: boolean }>();
const role = computed(() => ROLE_BY_ID[props.roleId]);

const SEEN_KEY = 'tavern.tutorialSeen';
const tutorial = ref(localStorage.getItem(SEEN_KEY) === null);
function dismiss() {
  localStorage.setItem(SEEN_KEY, '1');
  tutorial.value = false;
}
</script>

<template>
  <main class="page">
    <h2 class="title">{{ picked ? t.roleOwn : t.roleDrawn }}</h2>
    <div class="flex flex-col items-center gap-2 text-center">
      <span
        class="rounded-full p-[3px]"
        style="background: linear-gradient(135deg, #f2d279, #7a541e)"
      >
        <RolePortrait :role-id="roleId" class="bg-stage size-33 border-4 text-6xl" />
      </span>
      <strong class="foil text-[34px] leading-12">{{ role.name }}</strong>
      <p class="text-soft">{{ t.roleStats(player.seatIndex + 1, player.hp, player.crystals) }}</p>
    </div>
    <dl class="flex flex-col gap-2">
      <div class="note">
        <dt class="text-gold text-sm">{{ t.talent }}</dt>
        <dd>{{ t.named(role.talent.name, role.talent.text) }}</dd>
      </div>
      <div class="note border-focus">
        <dt class="text-focus text-sm">{{ t.skill }}</dt>
        <dd>{{ t.named(role.skill.name, role.skill.text) }}</dd>
      </div>
    </dl>
    <p class="text-soft leading-7">{{ t.skillLine(role.skillLine) }}</p>
    <div v-if="tutorial" role="note" class="note flex flex-col gap-2">
      <p>{{ t.tutorial }}</p>
      <button class="btn self-end" @click="dismiss">{{ t.tutorialClose }}</button>
    </div>
    <p class="actions text-muted">{{ t.lookUp }}</p>
  </main>
</template>
