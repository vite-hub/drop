<script setup lang="ts">
const actions = [
  { label: "Share", icon: "i-mingcute-group-2-line" },
  { label: "Activity", icon: "i-mingcute-history-line" },
  { label: "Pin", icon: "i-mingcute-pin-line" },
]
const shown = ref(["Share", "Activity"])
</script>

<template>
  <div class="demo my-4 grid justify-items-center gap-4 rounded-xl bg-muted px-3 py-6">
    <fieldset class="w-full rounded-xl border border-default bg-default p-4 shadow-sm">
      <legend class="sr-only">Try customizing an example pill</legend>
      <p class="mb-2 text-sm font-medium text-highlighted">Customize pill</p>
      <label v-for="action in actions" :key="action.label" class="flex cursor-pointer items-center gap-2 py-2 text-sm">
        <input v-model="shown" type="checkbox" class="size-4" :value="action.label" />
        <UIcon :name="action.icon" class="size-4" />
        {{ action.label }}
      </label>
    </fieldset>
    <div
      role="status"
      class="flex max-w-full flex-wrap items-center justify-center gap-3 rounded-xl bg-inverted p-3 text-xs text-inverted shadow-md"
    >
      <UIcon name="i-mingcute-chat-1-line" class="size-4" />
      <template v-for="action in actions" :key="action.label">
        <span v-if="shown.includes(action.label)" class="action flex items-center gap-1">
          <UIcon :name="action.icon" class="size-4" /> {{ action.label }}
        </span>
      </template>
      <UIcon name="i-mingcute-more-1-fill" class="size-4" />
    </div>
    <p class="text-center text-xs text-muted">Try the checkboxes. Your own pill stays the same.</p>
  </div>
</template>

<style scoped>
fieldset {
  max-width: 16rem;
}
input {
  accent-color: currentColor;
}
@media (width >= 40rem) {
  .demo {
    padding-block: 2.5rem;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .action {
    animation: enter 180ms ease-out;
  }
}
@keyframes enter {
  from {
    opacity: 0;
    transform: translateY(3px);
  }
}
</style>
