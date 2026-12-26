<script setup lang="ts">
import type { DropdownMenuItem } from "~/utils/controls"

const { folder = true, compact = false } = defineProps<{ folder?: boolean; compact?: boolean }>()
const emit = defineEmits<{ folder: []; site: []; doc: []; board: [] }>()

const items = computed<DropdownMenuItem[]>(() => [
  ...(folder
    ? [
        {
          label: "Folder",
          description: "Groups related drops",
          icon: "i-mingcute-folder-line",
          onSelect: () => emit("folder"),
        },
      ]
    : []),
  {
    label: "Doc",
    description: "A Markdown doc to write together",
    icon: KIND_ICONS.markdown,
    onSelect: () => emit("doc"),
  },
  {
    label: "Board",
    description: "A whiteboard to draw on together",
    icon: "i-mingcute-drawing-board-line",
    onSelect: () => emit("board"),
  },
  {
    label: "Site review",
    description: "Comments on a live URL",
    icon: "i-mingcute-globe-line",
    onSelect: () => emit("site"),
  },
])
</script>

<template>
  <UiDropdownMenu :items="items" :content="{ align: 'end' }" :ui="{ content: 'w-64' }">
    <UiButton
      aria-label="New"
      icon="i-mingcute-add-line"
      size="sm"
      :trailing-icon="compact ? undefined : 'i-mingcute-down-line'"
      :ui="{ trailingIcon: 'max-sm:hidden size-3.5 text-dimmed' }"
      variant="ghost"
    >
      <span v-if="!compact" class="max-sm:hidden">New</span>
    </UiButton>
  </UiDropdownMenu>
</template>
