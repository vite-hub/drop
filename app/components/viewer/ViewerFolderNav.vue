<script setup lang="ts">
import type { FolderReviewItem } from "#shared/types"

const props = withDefaults(
  defineProps<{
    folder: string
    items: FolderReviewItem[]
    at: number
    canApprove: boolean
    keys?: boolean
    to: (item: FolderReviewItem) => string
  }>(),
  { keys: true },
)
const emit = defineEmits<{ show: [index: number]; step: [by: -1 | 1]; approve: [] }>()
const open = defineModel<boolean>("open", { default: false })

const current = computed(() => props.items[props.at])
const countLabel = computed(
  () => `${props.folder}, ${props.at + 1} of ${props.items.length}. ${open.value ? "Hide" : "Show"} the list`,
)
const approveLabel = computed(() => (current.value?.approved ? "Approved, undo" : "Approve"))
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
        <nav ref="list" :aria-label="`Items in ${folder}`" class="p-1">
          <p class="truncate px-2 pt-1 pb-1.5 text-xs text-muted">{{ folder }}</p>
          <ol class="flex flex-col gap-px">
            <li v-for="(item, index) in items" :key="item.id">
              <NuxtLink
                :aria-current="index === at ? 'page' : undefined"
                :class="row"
                :to="to(item)"
                @click="pick($event, index)"
              >
                <span class="w-5 shrink-0 text-right text-xs text-muted tabular-nums">{{ index + 1 }}</span>
                <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
                <UIcon
                  v-if="item.linked"
                  aria-label="Linked from another folder"
                  class="size-3.5 shrink-0 text-muted"
                  data-linked
                  name="i-mingcute-arrow-right-up-line"
                />
                <UIcon
                  v-if="item.approved"
                  aria-label="Approved"
                  class="size-4 shrink-0 text-success"
                  name="i-mingcute-check-line"
                />
              </NuxtLink>
            </li>
          </ol>
        </nav>
      </template>
    </UPopover>
    <UTooltip text="Next" :kbds="!keys ? undefined : ['J']" :content="{ side: 'top', sideOffset: 8 }">
      <button
        :aria-keyshortcuts="!keys ? undefined : 'J'"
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
    <UTooltip text="Previous" :kbds="!keys ? undefined : ['K']" :content="{ side: 'top', sideOffset: 8 }">
      <button
        :aria-keyshortcuts="!keys ? undefined : 'K'"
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
    <template v-if="current?.pr && (canApprove || current.approved)">
      <span aria-hidden="true" class="mx-1 h-4 w-px shrink-0 bg-(--ui-border)" />
      <UTooltip
        v-if="canApprove"
        :text="current.approved ? 'Approved · undo' : 'Approve'"
        :kbds="['A']"
        :content="{ side: 'top', sideOffset: 8 }"
      >
        <button
          aria-keyshortcuts="A"
          :aria-label="approveLabel"
          :aria-pressed="current.approved"
          class="folder-approve"
          :data-approved="current.approved || undefined"
          data-usage="approve"
          type="button"
          @click="emit('approve')"
        >
          <UIcon class="size-3.5" name="i-mingcute-check-line" />
        </button>
      </UTooltip>
      <span v-else aria-label="Approved" class="folder-approve" data-approved role="img">
        <UIcon class="size-3.5" name="i-mingcute-check-line" />
      </span>
    </template>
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

.folder-approve.folder-approve {
  display: inline-grid;
  width: 28px;
  min-width: 28px;
  height: 28px;
  place-items: center;
  padding: 0;
  border-radius: 8px;
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
}

.folder-approve.folder-approve[data-approved] {
  background: var(--ui-success);
  color: #fff;
}

button.folder-approve.folder-approve:focus-visible {
  background: var(--ui-bg-inverted);
  color: var(--ui-text-inverted);
}

button.folder-approve.folder-approve[data-approved]:focus-visible {
  background: var(--ui-success);
  color: #fff;
}

@media (hover: hover) {
  button.folder-approve.folder-approve:hover {
    background: color-mix(in oklab, var(--ui-bg-inverted) 88%, transparent);
    color: var(--ui-text-inverted);
  }

  button.folder-approve.folder-approve[data-approved]:hover {
    background: color-mix(in oklab, var(--ui-success) 88%, black);
    color: #fff;
  }
}

@media (pointer: coarse) {
  .folder-count.folder-count {
    min-width: 44px;
  }

  .folder-arrow.folder-arrow,
  .folder-approve.folder-approve {
    width: 44px;
    min-width: 44px;
    height: 44px;
  }
}
</style>
