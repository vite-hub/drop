<script setup lang="ts">
import type { InboxFolder } from "#shared/inbox"

const selected = defineModel<string | undefined>({ required: true })

const { following, followedFolders } = useInbox()
const { data: mine } = useDrops()
const { data: shared } = useSharedWithMe()
const open = ref(false)
const folders = computed(() => {
  const byId = new Map<string, Pick<InboxFolder, "id" | "title" | "updatedAt">>()
  for (const folder of followedFolders.value) byId.set(folder.id, folder)
  for (const drop of [...shared.value, ...mine.value])
    if (followable(drop) && !byId.has(drop.id)) byId.set(drop.id, drop)
  return [...byId.values()].toSorted(
    (a, b) => Number(following.value.has(b.id)) - Number(following.value.has(a.id)) || b.updatedAt - a.updatedAt,
  )
})
const current = computed(() => folders.value.find((folder) => folder.id === selected.value))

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
    items: folders.value.map((folder) => ({
      label: folder.title,
      suffix: following.value.has(folder.id) ? "Following" : undefined,
      icon: "i-mingcute-folder-line",
      active: folder.id === selected.value,
      onSelect: () => pick(folder.id),
    })),
  },
])
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end' }">
    <UTooltip :text="current ? `Showing ${current.title}` : 'Filter by folder'" :disabled="open">
      <UButton
        :aria-label="current ? `Folder: ${current.title}` : 'Filter by folder'"
        class="max-w-40 min-w-0"
        color="neutral"
        icon="i-mingcute-folder-line"
        :label="current?.title"
        size="sm"
        :variant="current ? 'soft' : 'ghost'"
        :ui="{ label: 'truncate' }"
      />
    </UTooltip>
    <template #content>
      <UCommandPalette
        class="h-80 w-72"
        :groups="groups"
        placeholder="Search folders…"
        :ui="{ empty: 'py-8 text-sm text-muted' }"
        @update:open="(value) => !value && (open = false)"
      >
        <template #empty>No folders yet.</template>
      </UCommandPalette>
    </template>
  </UPopover>
</template>
