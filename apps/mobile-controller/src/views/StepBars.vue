<script setup lang="ts">
/** 加入流程走到第幾步 */
defineProps<{ at: number; of: number }>();
</script>

<template>
  <div class="-mt-2 flex justify-center gap-1.5" aria-hidden="true">
    <span
      v-for="i in of"
      :key="i"
      class="h-1"
      :class="i === at ? 'bg-focus w-7' : i < at ? 'bg-gold/60 w-3' : 'bg-line w-3'"
    />
  </div>
</template>
