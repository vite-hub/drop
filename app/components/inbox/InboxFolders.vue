<script setup lang="ts">
import type { InboxFolder } from "#shared/inbox"

const selected = defineModel<string | undefined>({ required: true })

const { following, followedFolders } = useInbox()
const { data: mine } = useDrops()
const { data: shared } = useSharedWithMe()
const folders = computed(() => {
  const byId = new Map<string, Pick<InboxFolder, "id" | "title" | "updatedAt">>()
  for (const folder of followedFolders.value) byId.set(folder.id, folder)
  for (const drop of [...shared.value, ...mine.value])
    if (followable(drop) && !byId.has(drop.id)) byId.set(drop.id, drop)
  return [...byId.values()].toSorted(
    (a, b) => Number(following.value.has(b.id)) - Number(following.value.has(a.id)) || b.updatedAt - a.updatedAt,
  )
})
</script>

<template>
  <InboxFolderFilter v-model="selected" :folders="folders" :following="following" />
</template>
