<script setup lang="ts">
defineProps<{ version: number; opening: boolean; publishing: boolean }>()
defineEmits<{ edit: []; publish: [] }>()
</script>

<template>
  <div
    class="unpublished-tab pointer-events-auto flex max-w-full min-w-0 shrink-0 items-center gap-1.5 border border-default bg-default py-0.5 pr-0.5 pl-2 text-xs text-muted"
    data-unpublished-tab
    role="status"
  >
    <UIcon aria-hidden="true" class="size-3.5 shrink-0" name="i-mingcute-edit-2-line" />
    <span class="min-w-0 truncate">
      <span class="font-medium text-toned">Unpublished edits</span> that v{{ version }} doesn't show yet
    </span>
    <UButton
      class="shrink-0"
      color="neutral"
      :disabled="publishing"
      label="Keep editing"
      :loading="opening"
      size="xs"
      variant="ghost"
      @click="$emit('edit')"
    />
    <UButton
      class="shrink-0"
      color="neutral"
      :disabled="opening"
      label="Publish"
      :loading="publishing"
      size="xs"
      variant="outline"
      @click="$emit('publish')"
    />
  </div>
</template>

<style scoped>
.unpublished-tab {
  position: relative;
  z-index: 1;
  margin-bottom: calc(-1 * var(--tab-overlap, 0px));
  padding-bottom: var(--tab-tuck, 0px);
  border-radius: 8px;
}
</style>
