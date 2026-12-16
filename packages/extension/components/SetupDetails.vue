<script setup lang="ts">
defineProps<{ label: string }>()
</script>

<template>
  <details class="group">
    <summary
      class="flex min-h-10 cursor-pointer list-none items-center gap-2 font-medium hover:text-highlighted [&::-webkit-details-marker]:hidden"
    >
      <Icon
        name="i-mingcute-right-line"
        class="size-4 text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none"
      />
      {{ label }}
    </summary>
    <slot />
  </details>
</template>
