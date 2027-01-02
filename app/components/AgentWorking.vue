<script setup lang="ts">
defineProps<{ name: string }>()
</script>

<template>
  <span class="agent-working">{{ name }} is working</span>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .agent-working {
    color: transparent;
    background: linear-gradient(90deg, var(--ui-text-muted) 35%, var(--ui-text) 50%, var(--ui-text-muted) 65%) 0 / 300%
      100%;
    background-clip: text;
    animation: agent-shimmer 1.6s linear infinite;
  }
}
@keyframes agent-shimmer {
  from {
    background-position: 100% 0;
  }
  to {
    background-position: 0 0;
  }
}
</style>
