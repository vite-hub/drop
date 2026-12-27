<script setup lang="ts" generic="T extends { id: string; title: string }">
import { dropPath } from "#shared/links"
import type { FolderReviewItem } from "#shared/types"

const props = withDefaults(
  defineProps<{
    folder: string
    list?: {
      to: string
      folder: { link: string; slug: string }
      items: FolderReviewItem[]
      link: (item: FolderReviewItem) => string
    }
    items: T[]
    at: number
    to: (item: T) => string
    variant?: "counter" | "dots" | "tabs"
    plain?: boolean
    more?: boolean
    listLabel?: string
  }>(),
  { variant: "dots" },
)
const emit = defineEmits<{ show: [index: number]; step: [by: -1 | 1]; list: [] }>()
const open = defineModel<boolean>("open", { default: false })

const [DefineList, ReuseList] = createReusableTemplate()
const [DefineArrow, ReuseArrow] = createReusableTemplate<{ by: -1 | 1; sideways?: boolean }>()

const MOST = 15
const first = computed(() => Math.max(0, Math.min(props.at - Math.floor(MOST / 2), props.items.length - MOST)))
const shown = computed(() =>
  props.items.slice(first.value, first.value + MOST).map((item, offset) => ({ item, index: first.value + offset })),
)
const edge = (index: number) =>
  (index === first.value && index > 0) || (index === first.value + MOST - 1 && index < props.items.length - 1)

const coarse = useMediaQuery("(pointer: coarse)")
const expanded = ref(false)
watch(open, (value) => value && (expanded.value = true))
const dots = useTemplateRef<HTMLElement>("dots")
onClickOutside(dots, () => (expanded.value = false), { ignore: ["[data-folder-list]"], detectIframe: true })

function pick(event: MouseEvent, index: number) {
  if (props.plain || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  emit("show", index)
}
function grow(event: MouseEvent) {
  if (!coarse.value || expanded.value) return
  event.preventDefault()
  event.stopImmediatePropagation()
  expanded.value = true
}
const listNav = useTemplateRef<HTMLElement>("listNav")
function focusCurrent(event: Event) {
  event.preventDefault()
  listNav.value?.querySelector<HTMLElement>("[aria-current=page]")?.focus()
}
const keys = computed(() => (props.list ? "J K [" : "J K"))
const meta = (item: FolderReviewItem) => item.where?.title ?? KIND_LABELS[item.kind]
const here = computed(() => props.at >= 0 && props.at < props.items.length)
const label = computed(() => (here.value ? `${props.folder}, ${props.at + 1} of ${props.items.length}` : props.folder))
const { copy } = useCopy()
const origin = useRequestURL().origin
const shareUrl = (item: { link: string; slug: string }) => `${origin}${dropPath(item)}`
const markdownLink = (title: string, item: { link: string; slug: string }) =>
  `[${title.replace(/[[\]\\]/g, "\\$&")}](${shareUrl(item)})`
const copies = computed(() => {
  if (!props.list) return []
  const { folder, items } = props.list
  const current = items[props.at]
  const rows = items.map((item) => `- ${markdownLink(item.title, item)}`)
  return [
    {
      label: "Copy folder",
      icon: "i-mingcute-copy-2-line",
      title: "Copy the folder's name and items as Markdown links",
      text: [markdownLink(props.folder, folder), "", ...rows].join("\n"),
      announce: "Folder copied",
    },
    {
      label: "Copy folder link",
      icon: "i-mingcute-folder-line",
      text: shareUrl(folder),
      announce: "Folder link copied",
    },
    ...(current
      ? [
          {
            label: "Copy link",
            icon: "i-mingcute-link-line",
            title: `Copy the link to ${current.title}`,
            text: shareUrl(current),
            announce: "Link copied",
          },
        ]
      : []),
  ]
})
const tabs = useTemplateRef<HTMLElement>("tabs")
function showCurrentTab() {
  tabs.value?.querySelector("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "nearest" })
}
watch([() => props.at, tabs], showCurrentTab, { flush: "post" })
const popover = {
  content: { align: "center", side: "top", sideOffset: 8, collisionPadding: 8, onOpenAutoFocus: focusCurrent },
  ui: {
    content: "z-[65] max-h-[min(36rem,70dvh)] w-[min(48rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain",
  },
} as const
</script>

<template>
  <DefineList>
    <nav ref="listNav" :aria-label="`In ${folder}`" class="@container/folder-list p-1" data-folder-list>
      <ol class="folder-table gap-y-px">
        <li v-for="(item, index) in list?.items" :key="item.id" class="folder-row">
          <NuxtLink
            :aria-current="index === at ? 'page' : undefined"
            class="folder-row rounded-md px-2 py-1.5 outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:ring-inset aria-[current=page]:bg-accented/70"
            :to="list?.link(item)"
            @click="pick($event, index)"
          >
            <ViewerFolderCells :item :linked="Boolean(item.linked)" :meta="meta(item)">
              <span class="block truncate text-sm font-medium text-highlighted">{{ item.title }}</span>
            </ViewerFolderCells>
          </NuxtLink>
        </li>
      </ol>
      <div v-if="list" class="mt-1 flex flex-wrap items-center border-t border-default pt-1">
        <button
          v-for="{ label: name, icon, title, text, announce } in copies"
          :key="name"
          class="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-elevated hover:text-highlighted focus-visible:text-highlighted"
          :title="title"
          type="button"
          @click="copy(text, { announce })"
        >
          <Icon class="size-3.5 shrink-0" :name="icon" />
          {{ name }}
        </button>
        <NuxtLink
          :to="list.to"
          class="ml-auto rounded-md px-2 py-1.5 text-sm text-muted hover:bg-elevated hover:text-highlighted focus-visible:text-highlighted"
        >
          Open folder
        </NuxtLink>
      </div>
    </nav>
  </DefineList>

  <DefineArrow v-slot="{ by, sideways }">
    <UiTooltip
      :text="by > 0 ? 'Next' : 'Previous'"
      :kbds="[by > 0 ? 'J' : 'K']"
      :content="{ side: 'right', sideOffset: by > 0 ? 6 : 30 }"
    >
      <button
        :aria-keyshortcuts="by > 0 ? 'J' : 'K'"
        :aria-label="by > 0 ? 'Next' : 'Previous'"
        class="folder-arrow"
        :data-usage="by > 0 ? 'folder-next' : 'folder-previous'"
        :disabled="by > 0 ? at >= items.length - 1 && !more : at <= 0"
        type="button"
        @click="emit('step', by)"
      >
        <Icon
          class="folder-arrow-icon"
          :name="
            sideways
              ? by > 0
                ? 'i-mingcute-right-line'
                : 'i-mingcute-left-line'
              : by > 0
                ? 'i-mingcute-down-line'
                : 'i-mingcute-up-line'
          "
        />
      </button>
    </UiTooltip>
  </DefineArrow>

  <nav
    v-if="variant === 'tabs'"
    :aria-label="label"
    :aria-keyshortcuts="keys"
    class="flex max-sm:hidden h-10 shrink-0 items-center gap-1 border-b border-default px-2 text-xs"
    data-folder-nav
  >
    <UiPopover v-model:open="open" :content="{ ...popover.content, align: 'start', side: 'bottom' }" :ui="popover.ui">
      <button
        aria-keyshortcuts="["
        :aria-label="`${open ? 'Hide' : 'Show'} the folder's items`"
        class="flex h-7 max-w-48 shrink-0 items-center gap-1.5 rounded-md px-2 text-muted outline-none hover:bg-elevated hover:text-highlighted focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) aria-expanded:bg-elevated"
        data-usage="folder-list"
        type="button"
      >
        <Icon class="size-3.5 shrink-0" name="i-mingcute-folder-line" />
        <span class="truncate">{{ folder }}</span>
        <Icon class="size-3 shrink-0" name="i-mingcute-down-line" />
      </button>
      <template #content><ReuseList /></template>
    </UiPopover>
    <span aria-hidden="true" class="mx-1 h-4 w-px shrink-0 bg-(--ui-border)" />
    <ul ref="tabs" class="flex min-w-0 items-center gap-1 overflow-x-auto p-0.5 [scrollbar-width:none]">
      <li v-for="(item, index) in list?.items" :key="item.id" class="w-44 min-w-24 shrink">
        <NuxtLink
          :aria-current="index === at ? 'page' : undefined"
          class="flex h-7 items-center gap-1.5 rounded-md px-2 text-muted outline-none hover:bg-elevated hover:text-highlighted focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) aria-[current=page]:bg-accented/70 aria-[current=page]:font-medium aria-[current=page]:text-highlighted"
          data-usage="folder-tab"
          draggable="false"
          :title="item.title"
          :to="list?.link(item)"
          @click="pick($event, index)"
        >
          <Icon class="size-3.5 shrink-0" :name="KIND_ICONS[item.kind]" />
          <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
          <span
            v-if="item.unseen && index !== at"
            :aria-label="`${item.unseen.count} new`"
            class="size-1.5 shrink-0 rounded-full bg-primary"
            role="img"
          />
        </NuxtLink>
      </li>
    </ul>
    <slot name="add" />
  </nav>

  <div
    v-else-if="variant === 'counter'"
    :aria-label="label"
    :aria-keyshortcuts="keys"
    class="folder-counter pointer-events-auto flex items-center justify-center"
    data-folder-nav
    role="group"
  >
    <span v-if="!list" class="folder-count">{{ at + 1 }}<span class="text-muted">/{{ items.length }}</span></span>
    <UiPopover v-else v-model:open="open" :content="popover.content" :ui="popover.ui">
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
    </UiPopover>
    <ReuseArrow :by="-1" />
    <ReuseArrow :by="1" />
  </div>

  <div
    v-else
    ref="dots"
    :aria-label="label"
    :aria-keyshortcuts="keys"
    class="pointer-events-auto flex items-center justify-center"
    :class="expanded ? 'folder-steps' : 'folder-dots'"
    :data-folder-expanded="expanded || undefined"
    data-folder-nav
    role="group"
  >
    <template v-if="expanded">
      <ReuseArrow :by="-1" :sideways="true" />
      <button
        v-if="!list && listLabel"
        :aria-label="listLabel"
        class="folder-count"
        data-usage="folder-list"
        type="button"
        @click="emit('list')"
      >
        {{ here ? at + 1 : "–" }}<span class="text-muted">/{{ items.length }}</span>
      </button>
      <span v-else-if="!list" class="folder-count"
        >{{ at + 1 }}<span class="text-muted">/{{ items.length }}</span></span
      >
      <UiPopover v-else v-model:open="open" :content="popover.content" :ui="popover.ui">
        <button
          :aria-label="`${open ? 'Hide' : 'Show'} the folder's items`"
          class="folder-count"
          data-usage="folder-list"
          type="button"
        >
          {{ at + 1 }}<span class="text-muted">/{{ items.length }}</span>
        </button>
        <template #content><ReuseList /></template>
      </UiPopover>
      <ReuseArrow :by="1" :sideways="true" />
    </template>
    <template v-else>
      <UiTooltip
        v-for="{ item, index } in shown"
        :key="item.id"
        :content="{ side: 'bottom', sideOffset: 2 }"
        :text="item.title"
      >
        <NuxtLink
          :aria-current="index === at ? 'page' : undefined"
          :aria-label="item.title"
          class="folder-dot"
          :class="{ more: edge(index) }"
          data-usage="folder-dot"
          :to="to(item)"
          @click="pick($event, index)"
          @click.capture="grow"
        />
      </UiTooltip>
      <UiPopover
        v-if="!coarse && list"
        v-model:open="open"
        :content="popover.content"
        :reference="dots ?? undefined"
        :ui="popover.ui"
      >
        <button
          aria-label="Show folder items"
          class="folder-list-trigger grid shrink-0 place-items-center rounded text-muted hover:text-highlighted focus-visible:outline-2 focus-visible:outline-(--ui-border-inverted) pointer-coarse:hidden"
          title="Show folder items"
          type="button"
        >
          <Icon class="size-3.5" name="i-mingcute-list-check-line" />
        </button>
        <template #content><ReuseList /></template>
      </UiPopover>
    </template>
  </div>
</template>

<style scoped>
/* Under the pill on a computer: the count, then two small chevrons, as in Linear, since J and K are the way to move. */
.folder-counter {
  height: 16px;
  gap: 2px;
  color: var(--ui-text-muted);
  font:
    500 13px/1 ui-sans-serif,
    system-ui,
    sans-serif;
}

.folder-counter button {
  display: inline-flex;
  height: 100%;
  min-width: 24px;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
}

.folder-counter .folder-count {
  margin-right: 2px;
  padding: 0 6px;
  font-variant-numeric: tabular-nums;
  color: var(--ui-text-highlighted);
}

.folder-counter .folder-arrow-icon {
  width: 14px;
  height: 14px;
}

@media (hover: hover) {
  .folder-counter button:not(:disabled):hover,
  .folder-counter .folder-count[aria-expanded="true"] {
    color: var(--ui-text-highlighted);
    background: var(--ui-bg-elevated);
  }
}

.folder-counter button:focus-visible {
  outline: 2px solid var(--ui-border-inverted);
}

.folder-arrow:disabled {
  opacity: 0.35;
  cursor: default;
}

.folder-dots {
  height: var(--folder-nav-height, 16px);
}

/* Only a mouse gets the list icon; a phone opens the list from the count its dots turn into. */
.folder-list-trigger {
  width: 24px;
  height: 16px;
}

.folder-dot {
  display: grid;
  width: 14px;
  height: 100%;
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

/* The grown dots keep their row: no surface and the same height, with wide buttons for a thumb. */
.folder-steps {
  height: var(--folder-nav-height, 16px);
  color: var(--ui-text-muted);
  font:
    500 13px/1 ui-sans-serif,
    system-ui,
    sans-serif;
}

.folder-steps button {
  display: inline-flex;
  height: 100%;
  min-width: 44px;
  align-items: center;
  justify-content: center;
  touch-action: manipulation;
}

.folder-steps .folder-count {
  padding: 0 4px;
  font-variant-numeric: tabular-nums;
  color: var(--ui-text-highlighted);
}

.folder-steps button:not(:disabled):active {
  color: var(--ui-text-highlighted);
}

.folder-steps .folder-arrow-icon {
  width: 16px;
  height: 16px;
}

@media (pointer: coarse) {
  .folder-dots,
  .folder-steps {
    height: var(--folder-nav-height, 24px);
  }

  .folder-counter {
    height: 24px;
  }

  .folder-counter button {
    min-width: 44px;
  }

  .folder-dot {
    width: 16px;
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
