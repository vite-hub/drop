<script setup lang="ts" generic="T extends { id: string; title: string }">
import type { FolderReviewItem } from "#shared/types"

defineProps<{
  back: string
  name: string
  items: T[]
  at: number
  to: (item: T) => string
  more?: boolean
  list?: {
    to: string
    folder: { link: string; slug: string }
    items: FolderReviewItem[]
    link: (item: FolderReviewItem) => string
  }
  listLabel?: string
}>()
const emit = defineEmits<{ back: []; show: [index: number]; step: [by: -1 | 1]; list: [] }>()
const open = defineModel<boolean>("open", { default: false })
</script>

<template>
  <div class="top-nav relative flex h-11 shrink-0 items-center" data-top-nav>
    <UiButton
      :aria-label="back"
      class="size-11 justify-center"
      icon="i-mingcute-arrow-left-line"
      variant="ghost"
      @click="emit('back')"
    />
    <div v-if="items.length > 1" class="pointer-events-none absolute inset-x-11 flex justify-center">
      <LazyViewerFolderNav
        v-model:open="open"
        :at="at"
        :folder="name"
        :items="items"
        :list="list"
        :list-label="listLabel"
        :more="more"
        :to="to"
        @list="emit('list')"
        @show="(index: number) => emit('show', index)"
        @step="(by: -1 | 1) => emit('step', by)"
      />
    </div>
  </div>
</template>

<style scoped>
.top-nav {
  --folder-nav-height: 44px;
}
</style>
