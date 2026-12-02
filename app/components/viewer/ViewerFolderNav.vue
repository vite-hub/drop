<script setup lang="ts">
import type { FolderReviewItem } from "#shared/types"

const props = defineProps<{
  folder: string
  folderTo: string
  items: FolderReviewItem[]
  at: number
  to: (item: FolderReviewItem) => string
}>()
const emit = defineEmits<{ show: [index: number]; step: [by: -1 | 1] }>()
const open = defineModel<boolean>("open", { default: false })

const countLabel = computed(
  () => `${props.folder}, ${props.at + 1} of ${props.items.length}. ${open.value ? "Hide" : "Show"} the list`,
)
function pick(event: MouseEvent, index: number) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  emit("show", index)
}
const list = useTemplateRef<HTMLElement>("list")
function focusCurrent(event: Event) {
  event.preventDefault()
  list.value?.querySelector<HTMLElement>("[aria-current=page]")?.focus()
}
const row =
  "flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-toned outline-none hover:bg-elevated hover:text-highlighted focus-visible:bg-elevated aria-[current=page]:font-medium aria-[current=page]:text-highlighted"
</script>

<template>
  <div aria-label="Folder review" class="flex shrink-0 items-center gap-0.5" data-folder-nav role="group">
    <UPopover
      v-model:open="open"
      :content="{ align: 'start', side: 'top', sideOffset: 8, onOpenAutoFocus: focusCurrent }"
      :ui="{ content: 'w-[min(20rem,calc(100vw-1rem))] max-h-[min(24rem,60dvh)] overflow-y-auto overscroll-contain' }"
    >
      <button
        aria-keyshortcuts="["
        :aria-label="countLabel"
        class="folder-count tabular-nums"
        data-usage="folder-list"
        type="button"
      >
        {{ at + 1 }}<span class="text-muted">&nbsp;/ {{ items.length }}</span>
      </button>
      <template #content>
        <nav ref="list" :aria-label="`Tasks in ${folder}`" class="p-1">
          <NuxtLink
            class="block truncate rounded-md px-2 pt-1 pb-1.5 text-xs text-muted outline-none hover:text-highlighted focus-visible:text-highlighted"
            :to="folderTo"
          >
            {{ folder }}
          </NuxtLink>
          <ol class="flex flex-col gap-px">
            <li v-for="(item, index) in items" :key="item.id">
              <NuxtLink
                :aria-current="index === at ? 'page' : undefined"
                :class="row"
                :to="to(item)"
                @click="pick($event, index)"
              >
                <span class="w-5 shrink-0 text-right text-xs text-muted tabular-nums">{{ index + 1 }}</span>
                <DropLabelChip v-if="item.label" :label="item.label" />
                <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
                <UIcon
                  v-if="item.linked"
                  aria-label="Linked from another folder"
                  class="size-3.5 shrink-0 text-muted"
                  data-linked
                  name="i-mingcute-arrow-right-up-line"
                />
              </NuxtLink>
            </li>
          </ol>
        </nav>
      </template>
    </UPopover>
    <UTooltip text="Next" :kbds="['J']" :content="{ side: 'top', sideOffset: 8 }">
      <button
        aria-keyshortcuts="J"
        aria-label="Next"
        class="folder-arrow"
        data-usage="folder-next"
        :disabled="at >= items.length - 1"
        type="button"
        @click="emit('step', 1)"
      >
        <UIcon name="i-mingcute-arrow-down-line" />
      </button>
    </UTooltip>
    <UTooltip text="Previous" :kbds="['K']" :content="{ side: 'top', sideOffset: 8 }">
      <button
        aria-keyshortcuts="K"
        aria-label="Previous"
        class="folder-arrow"
        data-usage="folder-previous"
        :disabled="at <= 0"
        type="button"
        @click="emit('step', -1)"
      >
        <UIcon name="i-mingcute-arrow-up-line" />
      </button>
    </UTooltip>
  </div>
</template>

<style scoped>
.folder-count.folder-count {
  min-width: 5ch;
  justify-content: center;
  padding: 0 6px;
  color: var(--ui-text-highlighted);
  font-variant-numeric: tabular-nums;
}

.folder-arrow.folder-arrow {
  width: 24px;
  min-width: 24px;
  padding: 0;
  justify-content: center;
}

.folder-arrow:disabled {
  opacity: 0.35;
  cursor: default;
}

@media (pointer: coarse) {
  .folder-count.folder-count {
    min-width: 44px;
  }

  .folder-arrow.folder-arrow {
    width: 44px;
    min-width: 44px;
    height: 44px;
  }
}
</style>
