<script setup lang="ts">
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <UiModal title="What's new" :ui="{ content: 'max-w-2xl' }" @update:open="(open) => !open && emit('close')">
    <template #body><ReleaseNotes /></template>
  </UiModal>
</template>
