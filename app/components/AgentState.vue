<script setup lang="ts">
defineProps<{ state?: "listening" | "working" | "closed" }>()
</script>

<template>
  <span class="agent-state relative grid shrink-0 rounded-full" :data-state="state"><slot /></span>
</template>

<style scoped>
.agent-state[data-state="listening"]::after {
  content: "";
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 28%;
  min-width: 6px;
  aspect-ratio: 1;
  border-radius: 50%;
  background: var(--ui-success);
  box-shadow: 0 0 0 2px var(--agent-state-behind, var(--ui-bg));
}
.agent-state[data-state="working"]::before {
  content: "";
  position: absolute;
  inset: -3px;
  border: 2px solid color-mix(in oklab, var(--ui-info) 25%, transparent);
  border-top-color: var(--ui-info);
  border-radius: 50%;
}
.agent-state[data-state="closed"] > :slotted(*) {
  opacity: 0.45;
  filter: grayscale(1);
}
@media (prefers-reduced-motion: no-preference) {
  .agent-state[data-state="working"]::before {
    animation: agent-working 0.9s linear infinite;
  }
}
@keyframes agent-working {
  to {
    rotate: 1turn;
  }
}
</style>
