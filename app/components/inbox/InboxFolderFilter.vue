<script setup lang="ts">
import type { InboxFolder } from "#shared/inbox"

const selected = defineModel<string | undefined>({ required: true })

const props = defineProps<{
  folders: Pick<InboxFolder, "id" | "title">[]
  following: Set<string>
}>()
const open = ref(false)
const current = computed(() => props.folders.find((folder) => folder.id === selected.value))

function pick(id: string | undefined) {
  selected.value = id
  open.value = false
}
const groups = computed(() => [
  {
    id: "all",
    items: [
      {
        label: "All folders",
        icon: "i-mingcute-inbox-line",
        active: !selected.value,
        onSelect: () => pick(undefined),
      },
    ],
  },
  {
    id: "folders",
    items: props.folders.map((folder) => ({
      label: folder.title,
      suffix: props.following.has(folder.id) ? "Following" : undefined,
      icon: "i-mingcute-folder-line",
      active: folder.id === selected.value,
      onSelect: () => pick(folder.id),
    })),
  },
])
</script>

<template>
  <UiPopover v-model:open="open" :content="{ align: 'end' }">
    <UiTooltip :text="current ? `Showing ${current.title}` : 'Filter by folder'" :disabled="open">
      <UiButton
        :aria-label="current ? `Folder: ${current.title}` : 'Filter by folder'"
        class="max-w-40 min-w-0 [&_[data-slot=label]]:truncate"
        icon="i-mingcute-folder-line"
        :label="current?.title ?? 'Filter by folder'"
        size="sm"
        :variant="current ? 'soft' : 'ghost'"
      />
    </UiTooltip>
    <template #content>
      <UiCommandPalette
        class="h-80 w-72"
        :groups="groups"
        placeholder="Search folders…"
        :ui="{ empty: 'py-8 text-sm text-muted' }"
        @update:open="(value) => !value && (open = false)"
      >
        <template #empty>No folders yet.</template>
      </UiCommandPalette>
    </template>
  </UiPopover>
</template>
