<script setup lang="ts">
/** 角色圓框頭像：沒有圖檔時露出角色名第一個字。大小由外面的 class 決定 */
import { ROLE_BY_ID } from '@tavern/catalog';
import type { RoleId } from '@tavern/protocol';
import { initial, roleFrame } from '../placeholders.ts';
import RoleAvatar from './RoleAvatar.vue';

defineProps<{ roleId: RoleId }>();
</script>

<template>
  <span class="avatar" :style="roleFrame(roleId)" aria-hidden="true">
    {{ initial(ROLE_BY_ID[roleId].name) }}
    <RoleAvatar :role-id="roleId" />
  </span>
</template>
