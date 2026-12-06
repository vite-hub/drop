<script setup lang="ts">
import type { FolderReviewItem } from "#shared/types"

const props = defineProps<{
  folder: string
  folderTo: string
  items: FolderReviewItem[]
  at: number
  to: (item: FolderReviewItem) => string
}>()
const emit = defineEmits<{ show: [index: number] }>()
const open = defineModel<boolean>("open", { default: false })

const MOST = 15
const first = computed(() => Math.max(0, Math.min(props.at - Math.floor(MOST / 2), props.items.length - MOST)))
const shown = computed(() =>
  props.items.slice(first.value, first.value + MOST).map((item, offset) => ({ item, index: first.value + offset })),
)
const more = (index: number) =>
  (index === first.value && index > 0) || (index === first.value + MOST - 1 && index < props.items.length - 1)

function pick(event: MouseEvent, index: number) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  emit("show", index)
}
const dots = useTemplateRef<HTMLElement>("dots")
const list = useTemplateRef<HTMLElement>("list")
function focusCurrent(event: Event) {
  event.preventDefault()
  list.value?.querySelector<HTMLElement>("[aria-current=page]")?.focus()
}
const meta = (item: FolderReviewItem) => item.where?.title ?? KIND_LABELS[item.kind]
</script>

<template>
  <div
    ref="dots"
    :aria-label="`${folder}, ${at + 1} of ${items.length}`"
    aria-keyshortcuts="J K ["
    class="folder-dots pointer-events-auto flex items-center justify-center"
    data-folder-nav
    role="group"
  >
    <UTooltip
      v-for="{ item, index } in shown"
      :key="item.id"
      :content="{ side: 'bottom', sideOffset: 2 }"
      :text="item.title"
    >
      <NuxtLink
        :aria-current="index === at ? 'page' : undefined"
        :aria-label="item.title"
        class="folder-dot"
        :class="{ more: more(index) }"
        data-usage="folder-dot"
        :to="to(item)"
        @click="pick($event, index)"
      />
    </UTooltip>
    <UPopover
      v-model:open="open"
      :content="{ align: 'center', side: 'top', sideOffset: 8, collisionPadding: 8, onOpenAutoFocus: focusCurrent }"
      :reference="dots ?? undefined"
      :ui="{
        content: 'z-[65] max-h-[min(36rem,70dvh)] w-[min(48rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain',
      }"
    >
      <button
        aria-label="Show folder items"
        class="folder-list-trigger grid shrink-0 place-items-center rounded text-muted hover:text-highlighted focus-visible:outline-2 focus-visible:outline-(--ui-border-inverted)"
        title="Show folder items"
        type="button"
      >
        <UIcon class="size-3.5" name="i-mingcute-list-check-line" />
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
  </div>
</template>

<style scoped>
.folder-dots {
  height: 16px;
}

.folder-list-trigger {
  width: 24px;
  height: 16px;
}

.folder-dot {
  display: grid;
  width: 14px;
  height: 16px;
  place-items: center;
  outline: none;
  touch-action: manipulation;
}

.folder-dot::after {
  width: 6px;
  height: 6px;
  border-radius: 3px;
  background: color-mix(in oklab, var(--ui-text-muted) 45%, transparent);
  content: "";
  transition:
    width 200ms var(--ease-out),
    background-color 150ms var(--ease-out),
    scale 150ms var(--ease-out);
}

.folder-dot.more::after {
  scale: 0.6;
}

.folder-dot[aria-current="page"] {
  width: 26px;
}

.folder-dot[aria-current="page"]::after {
  width: 18px;
  background: var(--ui-text-highlighted);
}

@media (hover: hover) {
  .folder-dot:hover::after {
    background: var(--ui-text-toned);
  }
}

.folder-dot:focus-visible::after {
  outline: 2px solid var(--ui-border-inverted);
  outline-offset: 2px;
}

@media (pointer: coarse) {
  .folder-dots {
    height: 24px;
  }

  .folder-list-trigger {
    height: 24px;
  }

  .folder-dot {
    width: 16px;
    height: 24px;
  }

  .folder-dot[aria-current="page"] {
    width: 28px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .folder-dot::after {
    transition: none;
  }
}
</style>
