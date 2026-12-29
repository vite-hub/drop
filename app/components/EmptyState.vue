<script setup lang="ts">
defineProps<{ icon: string; title: string; description?: string; error?: boolean }>()
</script>

<template>
  <div
    class="rounded-lg border border-dashed border-default px-6 py-12 text-center"
    :role="error ? 'alert' : undefined"
  >
    <Icon :name="icon" class="size-6" :class="error ? 'text-error' : 'text-dimmed'" />
    <p class="mt-3 font-medium text-highlighted">{{ title }}</p>
    <p v-if="description" class="mx-auto mt-1 max-w-sm text-sm text-pretty text-muted">{{ description }}</p>
    <div v-if="$slots.default" class="mt-4 flex justify-center gap-2"><slot /></div>
  </div>
</template>
