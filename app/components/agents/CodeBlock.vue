<script setup lang="ts">
const { code } = defineProps<{ code: string }>()
</script>

<template>
  <div class="flex items-start rounded-md border border-default bg-muted">
    <pre
      class="min-w-0 flex-1 overflow-x-auto rounded-md px-3 py-2.5 font-mono text-xs leading-5 text-highlighted outline-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
      tabindex="0"
    ><code>{{ code }}</code></pre>
    <DropCopyButton aria-label="Copy" class="m-1 shrink-0" size="xs" :value="code" />
  </div>
</template>
