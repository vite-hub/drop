<script setup lang="ts">
const emit = defineEmits<{ snooze: [until: number]; hold: [on: boolean] }>()
const openedAt = shallowRef<Date>()
const options = computed(() =>
  openedAt.value
    ? inboxSnoozeOptions(openedAt.value).map(({ label, at }) => ({
        label,
        suffix: reminderTime(at),
        onSelect: () => emit("snooze", at),
      }))
    : [],
)
function toggle(open: boolean) {
  if (open) openedAt.value = new Date()
  emit("hold", open)
}
</script>

<template>
  <UiDropdownMenu
    :items="options"
    :content="{ align: 'end' }"
    :ui="{ content: 'min-w-60 pointer-coarse:[&_[role=menuitem]]:min-h-11' }"
    @update:open="toggle"
  >
    <UiButton
      aria-label="Snooze"
      title="Snooze"
      class="text-muted hover:bg-accented pointer-coarse:size-11"
      icon="i-mingcute-time-line"
      size="xs"
      variant="ghost"
    />
    <template #item-trailing="{ item }">
      <span class="ml-3 text-xs text-muted tabular-nums">{{ item.suffix }}</span>
    </template>
  </UiDropdownMenu>
</template>
