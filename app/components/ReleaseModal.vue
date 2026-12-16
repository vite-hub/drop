<script setup lang="ts">
const props = defineProps<{ restoreFocus: () => void }>()
const emit = defineEmits<{ close: [] }>()

function closeAutoFocus(event: Event) {
  event.preventDefault()
  props.restoreFocus()
}
</script>

<template>
  <UiModal
    title="What's new"
    :content="{ onCloseAutoFocus: closeAutoFocus }"
    :ui="{ content: 'max-w-2xl' }"
    @update:open="(open) => !open && emit('close')"
  >
    <template #body><ReleaseNotes /></template>
  </UiModal>
</template>
