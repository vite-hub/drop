<script setup lang="ts">
const emit = defineEmits<{ snooze: [until: number]; hold: [on: boolean] }>()
const open = defineModel<boolean>("open", { default: false })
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
watch(open, (on) => {
  if (on) openedAt.value = new Date()
  emit("hold", on)
})
</script>

<template>
  <UiDropdownMenu
    v-model:open="open"
    :items="options"
    :content="{ align: 'end' }"
    :ui="{ content: 'z-[70] min-w-60 pointer-coarse:[&_[role=menuitem]]:min-h-11' }"
  >
    <slot>
      <UiButton
        aria-label="Snooze"
        title="Snooze"
        class="text-muted hover:bg-accented pointer-coarse:size-11"
        icon="i-mingcute-time-line"
        size="xs"
        variant="ghost"
      />
    </slot>
    <template #item-trailing="{ item }">
      <span class="ml-3 text-xs text-muted tabular-nums">{{ item.suffix }}</span>
    </template>
  </UiDropdownMenu>
</template>
