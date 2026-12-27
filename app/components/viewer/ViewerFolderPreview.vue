<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { folderGroups } from "#shared/folder-order"
import { dropPath, linkedDropPath, linkedDropTarget } from "#shared/links"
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
const { data: detail } = useApi<DropDetail>(() => `/api/drops/${props.child.id}`, {
  key: () => keys.drop(props.child.id),
  query: { omit: "content" },
  server: false,
})
const link = useShareUrl(() => props.child)
const items = computed(() =>
  detail.value?.children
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
  (item.href && linkedDropPath(item.href, origin, props.child.id)) ||
  item.href ||
  (props.publicView ? dropPath(item) : `/drops/${item.id}`)
const openItem = (item: DropSummary) =>
  outside(item) ? void window.open(item.href, "_blank", "noopener,noreferrer") : void navigateTo(toOf(item))
const warm = useWarmRows((id) => {
  const item = items.value?.find((entry) => entry.id === id)
  if (item && !item.href && item.kind !== "folder") warmDrop(item, { publicView: props.publicView })
})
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
  if (item.kind !== "folder" || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0 || !event.detail)
    return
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
  const item = list[index]!
  next.value = item.kind === "folder" ? item : null
  warm.focus(event, links[index])
  if (next.value) void showNext()
}
const about = computed(() =>
  [KIND_LABELS.folder, itemCount(props.child.items ?? 0), props.child.owner?.name].filter(Boolean).join(" · "),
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
        <UiTooltip text="Close preview">
          <UiButton
            aria-label="Close preview"
            icon="i-mingcute-close-line"
            size="sm"
            variant="ghost"
            @click="emit('close')"
          />
        </UiTooltip>
      </div>
      <div v-if="items" class="min-h-0 flex-1 overflow-y-auto p-1.5">
        <p v-if="!items.length" class="px-4 py-12 text-center text-sm text-muted">Nothing in this folder yet</p>
        <ul
          v-else
          ref="rows"
          :aria-label="`In ${title}`"
          class="flex flex-col gap-px"
          @focusin="warm.focusin"
          @keydown="walk"
          @keyup="warm.keyup"
          @pointerdown="warm.pointerdown"
          @pointerleave="warm.pointerleave"
          @pointerover="warm.pointerover"
        >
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
                <Icon v-else :name="KIND_ICONS[item.kind]" class="size-3.5" />
              </span>
              <span class="min-w-0 flex-1 truncate text-sm text-highlighted">{{ item.title }}</span>
              <Icon v-if="item.kind === 'folder'" name="i-mingcute-right-line" class="size-3.5 shrink-0 text-dimmed" />
            </NuxtLink>
          </li>
        </ul>
      </div>
      <div v-else class="min-h-0 flex-1 space-y-1 p-1.5">
        <UiSkeleton v-for="index in 3" :key="index" class="h-7 w-full" />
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
          <UiButton block class="flex-1" label="Open" size="sm" :to="to" />
          <UiTooltip text="Copy link">
            <DropCopyButton
              aria-label="Copy link"
              icon="i-mingcute-link-line"
              size="sm"
              :value="link"
              variant="outline"
            />
          </UiTooltip>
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
