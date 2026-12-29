<script setup lang="ts">
import type { FolderReviewItem } from "#shared/types"

const props = defineProps<{ item: FolderReviewItem }>()
const peek = usePeek(() => props.item)
</script>

<template>
  <DropPreview :kind="item.kind" :peek="peek ?? undefined" :thumbnail="item.thumbnail" :title="item.title" />
</template>
