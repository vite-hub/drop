<script setup lang="ts">
const { confirmLabel = "Confirm", destructive = false } = defineProps<{
  title: string
  description?: string
  confirmLabel?: string
  destructive?: boolean
}>()
const emit = defineEmits<{ close: [confirmed: boolean] }>()
</script>

<template>
  <UiModal :description="description" :title="title" @update:open="(value) => !value && emit('close', false)">
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UiButton label="Cancel" variant="ghost" @click="emit('close', false)" />
        <UiButton
          autofocus
          :color="destructive ? 'error' : 'neutral'"
          :label="confirmLabel"
          @click="emit('close', true)"
        />
      </div>
    </template>
  </UiModal>
</template>
