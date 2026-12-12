<script setup lang="ts">
defineProps<{ orientation?: "vertical" | "horizontal" }>()
</script>
<template>
  <div
    role="separator"
    :aria-orientation="orientation"
    class="shrink-0 bg-(--ui-border)"
    :class="orientation === 'vertical' ? 'w-px' : 'h-px w-full'"
  />
</template>
