<script setup lang="ts">
import type { FolderReviewItem } from "#shared/types"

const props = withDefaults(
  defineProps<{
    folder: string
    folderTo: string
    items: FolderReviewItem[]
    at: number
    to: (item: FolderReviewItem) => string
    /** `counter` sits in the pill on a computer; `dots` sit under it on a phone. */
    variant?: "counter" | "dots"
  }>(),
  { variant: "dots" },
)
const emit = defineEmits<{ show: [index: number]; step: [by: -1 | 1] }>()
const open = defineModel<boolean>("open", { default: false })

const [DefineList, ReuseList] = createReusableTemplate()
const [DefineArrow, ReuseArrow] = createReusableTemplate<{ by: -1 | 1 }>()

const MOST = 15
const first = computed(() => Math.max(0, Math.min(props.at - Math.floor(MOST / 2), props.items.length - MOST)))
const shown = computed(() =>
  props.items.slice(first.value, first.value + MOST).map((item, offset) => ({ item, index: first.value + offset })),
)
const more = (index: number) =>
  (index === first.value && index > 0) || (index === first.value + MOST - 1 && index < props.items.length - 1)

// A canvas, a board or a site takes the swipe, so on a touch screen the first tap on the dots grows them into
// Previous, the count and Next, big enough to press; a tap anywhere else shrinks them back.
const coarse = useMediaQuery("(pointer: coarse)")
const expanded = ref(false)
const dots = useTemplateRef<HTMLElement>("dots")
onClickOutside(dots, () => (expanded.value = false), { ignore: ["[data-folder-list]"] })

function pick(event: MouseEvent, index: number) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  emit("show", index)
}
// Capture runs before the link's own click, so the first tap grows the dots instead of opening the item.
function grow(event: MouseEvent) {
  if (!coarse.value || expanded.value) return
  event.preventDefault()
  event.stopImmediatePropagation()
  expanded.value = true
}
const list = useTemplateRef<HTMLElement>("list")
function focusCurrent(event: Event) {
  event.preventDefault()
  list.value?.querySelector<HTMLElement>("[aria-current=page]")?.focus()
}
const meta = (item: FolderReviewItem) => item.where?.title ?? KIND_LABELS[item.kind]
const label = computed(() => `${props.folder}, ${props.at + 1} of ${props.items.length}`)
const popover = {
  content: { align: "center", side: "top", sideOffset: 8, collisionPadding: 8, onOpenAutoFocus: focusCurrent },
  ui: {
    content: "z-[65] max-h-[min(36rem,70dvh)] w-[min(48rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain",
  },
} as const
</script>

<template>
  <DefineList>
    <nav ref="list" :aria-label="`In ${folder}`" class="@container/folder-list p-1" data-folder-list>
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
  </DefineList>

  <DefineArrow v-slot="{ by }">
    <UTooltip
      :text="by > 0 ? 'Next' : 'Previous'"
      :kbds="[by > 0 ? 'J' : 'K']"
      :content="{ side: 'top', sideOffset: 8 }"
    >
      <button
        :aria-keyshortcuts="by > 0 ? 'J' : 'K'"
        :aria-label="by > 0 ? 'Next' : 'Previous'"
        class="folder-arrow"
        :data-usage="by > 0 ? 'folder-next' : 'folder-previous'"
        :disabled="by > 0 ? at >= items.length - 1 : at <= 0"
        type="button"
        @click="emit('step', by)"
      >
        <UIcon class="folder-arrow-icon" :name="by > 0 ? 'i-mingcute-down-line' : 'i-mingcute-up-line'" />
      </button>
    </UTooltip>
  </DefineArrow>

  <div
    v-if="variant === 'counter'"
    :aria-label="label"
    aria-keyshortcuts="J K ["
    class="folder-counter flex shrink-0 items-center"
    data-folder-nav
    role="group"
  >
    <UPopover v-model:open="open" :content="popover.content" :ui="popover.ui">
      <button
        aria-keyshortcuts="["
        :aria-label="`${open ? 'Hide' : 'Show'} the folder's items`"
        class="folder-count"
        data-usage="folder-list"
        type="button"
      >
        {{ at + 1 }}<span class="text-muted">/{{ items.length }}</span>
      </button>
      <template #content><ReuseList /></template>
    </UPopover>
    <ReuseArrow :by="-1" />
    <ReuseArrow :by="1" />
  </div>

  <div
    v-else
    ref="dots"
    :aria-label="label"
    aria-keyshortcuts="J K ["
    class="pointer-events-auto flex items-center justify-center"
    :class="expanded ? 'folder-steps surface-review' : 'folder-dots'"
    :data-folder-expanded="expanded || undefined"
    data-folder-nav
    role="group"
  >
    <template v-if="expanded">
      <ReuseArrow :by="-1" />
      <UPopover v-model:open="open" :content="popover.content" :ui="popover.ui">
        <button
          :aria-label="`${open ? 'Hide' : 'Show'} the folder's items`"
          class="folder-count"
          data-usage="folder-list"
          type="button"
        >
          {{ at + 1 }}<span class="text-muted">/{{ items.length }}</span>
        </button>
        <template #content><ReuseList /></template>
      </UPopover>
      <ReuseArrow :by="1" />
    </template>
    <template v-else>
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
          @click.capture="grow"
        />
      </UTooltip>
      <UPopover v-model:open="open" :content="popover.content" :reference="dots ?? undefined" :ui="popover.ui">
        <button
          aria-label="Show folder items"
          class="folder-list-trigger grid shrink-0 place-items-center rounded text-muted hover:text-highlighted focus-visible:outline-2 focus-visible:outline-(--ui-border-inverted)"
          title="Show folder items"
          type="button"
        >
          <UIcon class="size-3.5" name="i-mingcute-list-check-line" />
        </button>
        <template #content><ReuseList /></template>
      </UPopover>
    </template>
  </div>
</template>

<style scoped>
/* In the pill: the count and two narrow chevrons, small on purpose, since J and K are the way to move. */
.folder-counter .folder-count.folder-count {
  padding: 0 4px 0 6px;
  font-variant-numeric: tabular-nums;
  color: var(--ui-text-highlighted);
}

.folder-counter .folder-arrow.folder-arrow {
  width: 20px;
  min-width: 20px;
  padding: 0;
  justify-content: center;
}

.folder-arrow:disabled {
  opacity: 0.35;
  cursor: default;
}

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

/* The grown dots: a small pill of their own, at the top of the gap the dock opens for it. */
.folder-steps {
  align-self: flex-start;
  margin-top: 0.5rem;
  gap: 2px;
  border: 1px solid var(--ui-border);
  border-radius: 12px;
  background: var(--review-surface);
  padding: 4px;
  color: var(--ui-text-toned);
  font:
    500 14px/1 ui-sans-serif,
    system-ui,
    sans-serif;
}

.folder-steps button {
  display: inline-flex;
  min-width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  touch-action: manipulation;
}

.folder-steps .folder-count {
  padding: 0 8px;
  font-variant-numeric: tabular-nums;
  color: var(--ui-text-highlighted);
}

.folder-steps button:not(:disabled):active {
  background: rgb(255 255 255 / 8%);
}

.folder-steps .folder-arrow-icon {
  width: 20px;
  height: 20px;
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

  .folder-counter .folder-count.folder-count,
  .folder-counter .folder-arrow.folder-arrow {
    min-width: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .folder-dot::after {
    transition: none;
  }
}
</style>
