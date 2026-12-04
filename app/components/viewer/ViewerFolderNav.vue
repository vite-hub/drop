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
const meta = (item: FolderReviewItem) => item.where?.title ?? KIND_LABELS[item.kind]
</script>

<template>
  <div aria-label="Folder review" class="flex shrink-0 items-center gap-0.5" data-folder-nav role="group">
    <UPopover
      v-model:open="open"
      :content="{ align: 'center', side: 'top', sideOffset: 8, collisionPadding: 8, onOpenAutoFocus: focusCurrent }"
      :ui="{ content: 'w-[min(48rem,calc(100vw-1rem))] max-h-[min(36rem,70dvh)] overflow-y-auto overscroll-contain' }"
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
        <nav ref="list" :aria-label="`In ${folder}`" class="@container/folder-list p-1">
          <ol class="folder-table gap-y-px">
            <li v-for="(item, index) in items" :key="item.id" class="folder-row">
              <NuxtLink
                :aria-current="index === at ? 'page' : undefined"
                class="folder-row rounded-md px-2 py-1.5 outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:ring-inset aria-[current=page]:bg-accented/70"
                :to="to(item)"
                @click="pick($event, index)"
              >
                <ViewerFolderCells :item :linked="Boolean(item.linked)" :meta="meta(item)">
                  <span class="block truncate text-sm font-medium text-highlighted">{{ item.title }}</span>
                </ViewerFolderCells>
              </NuxtLink>
            </li>
          </ol>
          <div class="mt-1 flex justify-end border-t border-default pt-1">
            <NuxtLink
              :to="folderTo"
              class="rounded-md px-2 py-1.5 text-sm text-muted hover:bg-elevated hover:text-highlighted focus-visible:text-highlighted"
            >
              Open folder
            </NuxtLink>
          </div>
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
        <UIcon name="i-mingcute-down-line" />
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
        <UIcon name="i-mingcute-up-line" />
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
