<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { planDocument } from "#shared/documents"
import { folderGroups } from "#shared/folder-order"
import { dropPath, linkedDropPath, linkedDropTarget } from "#shared/links"
import { videoType } from "#shared/plans"
import { linkSource } from "#shared/resources"
import type { DropDetail, DropSummary } from "#shared/types"

const props = defineProps<{
  child: DropSummary
  to: string
  title: string
  width: number
  renames?: boolean
  publicView?: boolean
}>()
const emit = defineEmits<{ close: []; rename: [title: string | null] }>()
const renaming = ref(false)
function renamed(title: string | null) {
  renaming.value = false
  emit("rename", title)
}
const origin = useRequestURL().origin
const target = computed(() => (props.child.href ? linkedDropTarget(props.child.href, origin) : null))
const shownId = computed(() => target.value?.id ?? props.child.id)
const version = computed(() => target.value?.version)
const { data: detail } = useApi<DropDetail>(() => `/api/drops/${shownId.value}`, {
  key: () => keys.drop(shownId.value, version.value),
  query: computed(() => (version.value === undefined ? {} : { v: version.value })),
  server: false,
})
const link = useShareUrl(() => props.child)
const colorMode = useColorMode()
const dark = computed(() => colorMode.value === "dark")
const url = computed(() => detail.value?.url)
const shown = computed(() => (target.value && detail.value) || props.child)
const video = computed(() => (shown.value.kind === "file" ? videoType(shown.value.filename) : undefined))
const COMPACT_CSS =
  "<style>main{width:auto;padding:1rem 1.25rem 2rem}.typeset{font-size:.875rem;--typeset-leading:1.6}</style>"
const srcdoc = computed(() => {
  const drop = detail.value
  if (!drop) return ""
  if (drop.kind === "markdown" && drop.html)
    return planDocument("markdown", drop.content ?? "", dark.value, drop.html).replace(
      "</head>",
      `${COMPACT_CSS}</head>`,
    )
  if (drop.kind === "html" && drop.content) return planDocument("html", drop.content, dark.value)
  if (drop.kind === "file" && drop.html) return planDocument("file", "", dark.value, drop.html)
  return ""
})
const items = computed(() =>
  shown.value.kind === "folder" && detail.value?.children
    ? folderGroups(detail.value.children, detail.value.role).flatMap((group) => group.items)
    : undefined,
)
const next = shallowRef<DropSummary | null>(null)
function closeNext() {
  unpinRow()
  next.value = null
}
const outside = (item: DropSummary) => (item.href && !linkedDropTarget(item.href, origin) ? item.href : undefined)
const toOf = (item: DropSummary) =>
  (item.href && linkedDropPath(item.href, origin, shownId.value)) ||
  item.href ||
  (props.publicView ? dropPath(item) : `/drops/${item.id}`)
const openItem = (item: DropSummary) =>
  outside(item) ? void window.open(item.href, "_blank", "noopener,noreferrer") : void navigateTo(toOf(item))
const rows = useTemplateRef("rows")
const column = useTemplateRef("column")
const pinned = shallowRef<{ id: string; row: HTMLAnchorElement; height: string; style: Record<string, string> }>()
function pinRow(row: HTMLAnchorElement, id: string) {
  const scroller = row.closest("aside")
  const list = rows.value?.parentElement
  if (!scroller || !list) return
  const bounds = row.getBoundingClientRect()
  const viewport = scroller.getBoundingClientRect()
  const visible = list.getBoundingClientRect()
  const clip = [
    Math.max(0, visible.top - bounds.top),
    Math.max(0, bounds.right - Math.min(viewport.right, visible.right)),
    Math.max(0, bounds.bottom - visible.bottom),
    Math.max(0, Math.max(viewport.left, visible.left) - bounds.left),
  ]
  pinned.value = {
    id,
    row,
    height: `${bounds.height}px`,
    style: {
      position: "fixed",
      left: `${bounds.left}px`,
      top: `${bounds.top}px`,
      width: `${bounds.width}px`,
      clipPath: `inset(${clip.map((value) => `${value}px`).join(" ")})`,
    },
  }
}
function unpinRow() {
  pinned.value = undefined
}
async function showNext(behavior: ScrollBehavior = "smooth") {
  await nextTick()
  column.value?.scrollIntoView({ block: "nearest", inline: "nearest", behavior })
}
function releasePointer(event: Event) {
  if (event.currentTarget === pinned.value?.row) unpinRow()
}
function pickItem(event: MouseEvent, item: DropSummary) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0 || !event.detail) return
  event.preventDefault()
  if (event.detail > 1 && next.value?.id === item.id) return openItem(item)
  const row = event.currentTarget
  if (pinned.value?.row !== row) {
    unpinRow()
    const touch = "pointerType" in event && event.pointerType === "touch"
    if (!touch && row instanceof HTMLAnchorElement && row.matches(":hover")) pinRow(row, item.id)
  }
  next.value = item
  void showNext(pinned.value ? "instant" : "smooth")
}
function walk(event: KeyboardEvent) {
  if (event.key === "Escape") return closeNext()
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  const list = items.value
  if (!step || !list?.length) return
  const links = Array.from(rows.value?.querySelectorAll<HTMLAnchorElement>("a[data-id]") ?? [])
  const at = links.findIndex((row) => row === event.target)
  if (at === -1) return
  event.preventDefault()
  unpinRow()
  const index = Math.min(list.length - 1, Math.max(0, at + step))
  next.value = list[index]!
  links[index]?.focus()
  void showNext()
}
const about = computed(() =>
  [
    KIND_LABELS[props.child.kind],
    props.child.kind === "folder"
      ? itemCount(props.child.items ?? 0)
      : props.child.where
        ? `in ${props.child.where.title}`
        : props.child.href
          ? linkSource(props.child.href)
          : props.child.size
            ? formatBytes(props.child.size)
            : null,
    props.child.owner?.name,
  ]
    .filter(Boolean)
    .join(" · "),
)
</script>

<template>
  <div class="flex h-full">
    <div class="flex h-full shrink-0 flex-col" :style="{ width: `${width}rem` }">
      <div class="flex shrink-0 items-start gap-2 border-b border-default py-2.5 pr-2 pl-4">
        <div class="min-w-0 flex-1">
          <ViewerRename v-if="renaming" :label="`Rename ${title}`" :title @done="renamed" />
          <p
            v-else
            class="truncate text-sm font-medium text-highlighted"
            :class="renames && 'cursor-text'"
            :title="renames ? `${title} · Double-click to rename` : title"
            @dblclick="renaming = Boolean(renames)"
          >
            {{ title }}
          </p>
          <p class="mt-0.5 truncate text-xs text-muted">{{ about }}</p>
        </div>
        <UTooltip text="Close preview">
          <UButton
            aria-label="Close preview"
            color="neutral"
            icon="i-mingcute-close-line"
            size="sm"
            variant="ghost"
            @click="emit('close')"
          />
        </UTooltip>
      </div>
      <div v-if="items" class="min-h-0 flex-1 overflow-y-auto p-1.5">
        <p v-if="!items.length" class="px-4 py-12 text-center text-sm text-muted">Nothing in this folder yet</p>
        <ul v-else ref="rows" :aria-label="`In ${title}`" class="flex flex-col gap-px" @keydown="walk">
          <li
            v-for="item in items"
            :key="item.id"
            :style="{ minHeight: pinned?.id === item.id ? pinned.height : undefined }"
          >
            <NuxtLink
              :aria-current="next?.id === item.id ? 'true' : undefined"
              class="flex items-center gap-2 rounded-md px-2 py-1 outline-none select-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:ring-inset"
              :class="
                pinned?.id === item.id
                  ? 'z-20 bg-accented'
                  : next?.id === item.id
                    ? 'bg-accented/70'
                    : 'hover:bg-elevated'
              "
              :data-id="item.id"
              draggable="false"
              :rel="outside(item) ? 'noopener noreferrer' : undefined"
              :style="pinned?.id === item.id ? pinned.style : undefined"
              :target="outside(item) ? '_blank' : undefined"
              :to="toOf(item)"
              @blur="releasePointer"
              @click.capture="pickItem($event, item)"
              @pointerleave="releasePointer"
              @wheel.passive="releasePointer"
            >
              <span
                class="grid size-6 shrink-0 place-items-center rounded-md bg-elevated text-muted ring-1 ring-default ring-inset"
              >
                <ViewerResourceIcon v-if="item.href" class="size-3.5!" :url="item.href" />
                <UIcon v-else :name="KIND_ICONS[item.kind]" class="size-3.5" />
              </span>
              <span class="min-w-0 flex-1 truncate text-sm text-highlighted">{{ item.title }}</span>
              <UIcon v-if="item.kind === 'folder'" name="i-mingcute-right-line" class="size-3.5 shrink-0 text-dimmed" />
            </NuxtLink>
          </li>
        </ul>
      </div>
      <div v-else class="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-muted">
        <img
          v-if="shown.kind === 'image' && (url || shown.thumbnail)"
          :alt="child.title"
          class="max-h-full max-w-full object-contain p-4"
          :src="url || shown.thumbnail"
        />
        <video v-else-if="video && url" class="max-h-full max-w-full" controls preload="metadata">
          <source :src="url" :type="video" />
        </video>
        <iframe
          v-else-if="srcdoc"
          class="absolute inset-0 size-full bg-default"
          sandbox=""
          :srcdoc
          :title="child.title"
        />
        <div v-else class="px-6 text-center">
          <ViewerResourceIcon v-if="child.href" class="mx-auto size-10!" :url="child.href" />
          <UIcon v-else :name="KIND_ICONS[child.kind]" class="size-10 text-dimmed" />
          <p v-if="detail?.excerpt" class="mt-3 line-clamp-4 text-sm text-muted">{{ detail.excerpt }}</p>
        </div>
      </div>
      <div class="shrink-0 space-y-3 border-t border-default p-3">
        <p class="flex min-w-0 items-center gap-1.5 px-1 text-xs text-muted">
          <AgentIcon class="size-3.5" :kind="child.actorKind" :name="child.harness ?? child.actorName" />
          <span class="min-w-0 truncate"
            ><span class="text-default">{{ child.harness ?? child.actorName }}</span
            ><span v-if="child.harness" class="text-dimmed"> via {{ child.actorName }}</span>
            {{ child.version > 1 ? "updated it" : "added it" }}
            <RelativeTime format="short" :at="child.updatedAt"
          /></span>
        </p>
        <div class="flex gap-2">
          <UButton
            block
            class="flex-1"
            color="neutral"
            label="Open"
            :rel="child.href ? 'noopener noreferrer' : undefined"
            size="sm"
            :target="child.href ? '_blank' : undefined"
            :to="to"
          />
          <UTooltip text="Copy link">
            <DropCopyButton
              aria-label="Copy link"
              icon="i-mingcute-link-line"
              size="sm"
              :value="child.href ?? link"
              variant="outline"
            />
          </UTooltip>
          <UTooltip v-if="url && child.kind !== 'folder'" text="Download">
            <UButton
              aria-label="Download"
              color="neutral"
              :download="child.filename"
              :href="url"
              icon="i-mingcute-download-2-line"
              size="sm"
              variant="outline"
            />
          </UTooltip>
        </div>
      </div>
    </div>
    <div v-if="next" ref="column" class="flex h-full shrink-0">
      <div class="w-px shrink-0 bg-(--ui-border)" />
      <ViewerFolderPreview
        :key="next.id"
        :child="next"
        :public-view
        :title="next.title"
        :to="toOf(next)"
        :width
        @close="closeNext"
      />
    </div>
  </div>
</template>
