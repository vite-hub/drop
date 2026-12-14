<script setup lang="ts">
defineProps<{ color?: string; label?: string; variant?: string; icon?: string }>()
</script>
<template>
  <span
    class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ring-inset"
    :class="[
      variant !== 'soft' && 'ring',
      color === 'error'
        ? 'bg-error/10 text-error ring-error/25'
        : ['text-toned ring-default', variant !== 'outline' && 'bg-elevated'],
    ]"
    ><Icon v-if="icon" :name="icon" class="size-3.5" /><slot>{{ label }}</slot></span
  >
</template>
