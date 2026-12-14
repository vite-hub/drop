<script setup lang="ts">
import { breakpointsTailwind } from "@vueuse/core"
import { dropPath, linkedDropPath } from "#shared/links"
import { folderGroups, type Position, placeInFolder } from "#shared/folder-order"
import { linkSource } from "#shared/resources"
import type { DropDetail, DropLabel, DropSummary, FolderRowStatus } from "#shared/types"

const props = defineProps<{
  dockClearance: boolean
  drop: DropDetail
  publicView?: boolean
  showDescription?: boolean
}>()
const { createBoard, createDoc, createFolder, newSite, place, rename, remove } = useDropActions()
const folderDialog = useFolderDialog()
const placed = ref(new Map<string, number>())
const children = computed(() =>
  (props.drop.children ?? []).map((child) =>
    placed.value.has(child.id) ? { ...child, placedAt: placed.value.get(child.id)! } : child,
  ),
)
const labelFilter = ref<string | null>(null)
const labelCounts = computed(() => {
  const counts = new Map<string, { label: DropLabel; count: number }>()
  for (const child of children.value) {
    if (!child.label) continue
    const entry = counts.get(child.label.definitionId)
    if (entry) entry.count++
    else counts.set(child.label.definitionId, { label: child.label, count: 1 })
  }
  return [...counts.values()].toSorted((a, b) => a.label.key.localeCompare(b.label.key))
})
watch(labelCounts, (list) => {
  if (labelFilter.value && !list.some((entry) => entry.label.definitionId === labelFilter.value))
    labelFilter.value = null
})
const shown = computed(() =>
  labelFilter.value
    ? children.value.filter((child) => child.label?.definitionId === labelFilter.value)
    : children.value,
)
const groups = computed(() => folderGroups(shown.value, props.drop.role))
const wherePlaces = computed(() => children.value.some((child) => child.where || child.href))
const ordered = computed(() => groups.value.flatMap((group) => group.items))
const origin = useRequestURL().origin
const linked = (child: DropSummary) => (child.href ? linkedDropPath(child.href, origin, props.drop.id) : undefined)
const outside = (child: DropSummary) => (linked(child) ? undefined : child.href)
const route = useRoute()
const to = (child: DropSummary) =>
  linked(child) ??
  child.href ??
  (route.path === "/inbox"
    ? `/inbox?${new URLSearchParams({ ...(typeof route.query.folder === "string" ? { folder: route.query.folder } : {}), drop: child.id })}`
    : props.publicView
      ? dropPath(child)
      : `/drops/${child.id}`)
const open = (child: DropSummary) =>
  outside(child) ? void window.open(child.href, "_blank", "noopener,noreferrer") : void navigateTo(to(child))
const meta = (child: DropSummary) =>
  child.where
    ? child.where.title
    : [
        child.kind === "folder"
          ? itemCount(child.items ?? 0)
          : child.href
            ? linkSource(child.href)
            : KIND_LABELS[child.kind],
        child.owner?.name,
      ]
        .filter(Boolean)
        .join(" · ")
const isLinked = (child: DropSummary) => Boolean(child.where || linked(child))
const { data: me } = useMe()
const { data: statuses } = useApi<{ rows: Record<string, FolderRowStatus> }>(
  () => `/api/drops/${props.drop.id}/folder-decisions`,
  {
    key: () => `folder-decisions:${props.drop.id}`,
    server: false,
    immediate: Boolean(me.value),
    watch: [() => props.drop.children, me],
  },
)
const statusOf = (child: DropSummary) => (me.value ? statuses.value?.rows[child.id] : undefined)
const palette = Boolean(injectPaletteContext())
const openPalette = usePaletteOpener()
const searchable = computed(() => Boolean(me.value) && children.value.length > 0)
const search = ref("")
const searchFolder = () => openPalette(`${inFolder(props.drop.title)} `)
usePaletteOffer("scope", () => (me.value ? { id: props.drop.id, title: props.drop.title } : null))
defineShortcuts({ "/": () => palette && searchable.value && searchFolder() })
const live = computed(() => !props.drop.trashedAt)
const canFollow = computed(() => me.value && followable(props.drop))
const adds = computed(() => live.value && Boolean(me.value) && (props.drop.isOwner || Boolean(props.drop.teamFolder)))
const addsFolders = computed(() => props.drop.isOwner)
const reorders = computed(() => adds.value && !props.drop.role && !search.value.trim() && labelFilter.value === null)
const dragging = ref<string | null>(null)
const over = ref<{ id: string; after: boolean } | null>(null)

async function move(child: DropSummary, position: Position) {
  if (!reorders.value) return
  const next = placeInFolder(children.value, child.id, position, Date.now())
  if (!next) return
  placed.value = next
  await place(child, props.drop.id, position)
  placed.value = new Map()
}

const rowIn = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>("[data-row]") : null

function dragStart(event: DragEvent) {
  const row = rowIn(event.target)
  if (!reorders.value || !row?.draggable || !event.dataTransfer) return
  dragging.value = row.dataset.row ?? null
  event.dataTransfer.effectAllowed = "move"
  event.dataTransfer.setData("text/plain", row.dataset.row ?? "")
}

function dragOver(event: DragEvent) {
  const row = rowIn(event.target)
  if (!reorders.value || !dragging.value || !row?.draggable || !row.dataset.row || !event.dataTransfer) return
  event.preventDefault()
  event.stopPropagation()
  event.dataTransfer.dropEffect = "move"
  const box = row.getBoundingClientRect()
  over.value = { id: row.dataset.row, after: event.clientY > box.top + box.height / 2 }
}

function keepFromUpload(event: DragEvent) {
  if (dragging.value) event.stopPropagation()
}

function dragEnd() {
  dragging.value = null
  over.value = null
}

function dragDrop(event: DragEvent) {
  const child = children.value.find((item) => item.id === dragging.value)
  const target = over.value
  if (!dragging.value) return
  event.preventDefault()
  event.stopPropagation()
  dragEnd()
  if (reorders.value && child && target && target.id !== child.id && rowIn(event.target)?.dataset.row === target.id)
    void move(child, target.after ? { after: target.id } : { before: target.id })
}
usePaletteOffer("folder", () =>
  adds.value ? { id: props.drop.id, title: props.drop.title, folders: addsFolders.value } : null,
)

async function newFolder() {
  const input = await folderDialog({ inside: props.drop.title })
  if (input && (await createFolder(input.title, props.drop, { description: input.description })))
    await refreshNuxtData(keys.drop(props.drop.id))
}

const wide = useBreakpoints(breakpointsTailwind, { ssrWidth: 1280 }).greaterOrEqual("lg")
const selected = ref<string | null>(null)
const picked = computed(() =>
  wide.value ? children.value.find((child) => child.id === selected.value && child.kind === "folder") : undefined,
)
const list = useTemplateRef("list")
const rowOf = (id: string) => list.value?.querySelector<HTMLElement>(`[data-id="${id}"]`)
let pickedAt = 0
const slowClick = useTimeoutFn((child: DropSummary) => startRename(child), 500, { immediate: false })
function pick(event: MouseEvent, child: DropSummary) {
  if (
    child.kind !== "folder" ||
    !wide.value ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.button !== 0 ||
    !event.detail
  )
    return
  event.preventDefault()
  slowClick.stop()
  if (event.detail > 1) return open(child)
  if (selected.value !== child.id) {
    selected.value = child.id
    pickedAt = event.timeStamp
    return
  }
  const onName = event.target instanceof Element && event.target.closest("[data-name]")
  if (onName && event.timeStamp - pickedAt > 500) slowClick.start(child)
}

const warm = useWarmRows((id) => {
  const child = children.value.find((item) => item.id === id)
  if (child && !child.href && child.kind !== "folder") warmDrop(child, { publicView: props.publicView })
})

const manages = (child: DropSummary) =>
  Boolean(me.value) &&
  !props.publicView &&
  live.value &&
  (me.value?.role === "admin" || (props.drop.teamFolder ? !child.owner && !child.teamFolder : props.drop.isOwner))
const trashes = (child: DropSummary) => manages(child) || (adds.value && Boolean(props.drop.teamFolder))
const renaming = ref<string | null>(null)
const titles = ref<Record<string, string>>({})
const nameOf = (child: DropSummary) => titles.value[child.id] ?? child.title
function startRename(child: DropSummary) {
  slowClick.stop()
  if (manages(child)) renaming.value = child.id
}
async function renamed(child: DropSummary, title: string | null) {
  const focused = renaming.value === child.id
  renaming.value = null
  if (focused) void nextTick(() => rowOf(child.id)?.focus())
  if (!title) return
  titles.value = { ...titles.value, [child.id]: title }
  if (await rename(child, title)) await refreshNuxtData(keys.drop(props.drop.id))
  const { [child.id]: _, ...rest } = titles.value
  titles.value = rest
}

const moveTo = useMoveDialog()
const { copy } = useCopy()
const menuDrop = shallowRef<DropSummary | null>(null)
function aim(event: MouseEvent) {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-id]") : null
  const child = children.value.find((item) => item.id === row?.dataset.id)
  if (!child || (event.target instanceof Element && event.target.closest("input"))) return event.stopPropagation()
  menuDrop.value = child
  if (wide.value) selected.value = child.id
}
const menu = computed(() => {
  const child = menuDrop.value
  if (!child) return []
  return [
    [
      { label: "Open", icon: "i-mingcute-arrow-right-up-line", onSelect: () => open(child) },
      child.href
        ? {
            label: "Open in Drop",
            icon: "i-mingcute-arrow-right-line",
            to: props.publicView ? dropPath(child) : `/drops/${child.id}`,
          }
        : { label: "Open in new tab", icon: "i-mingcute-external-link-line", to: to(child), target: "_blank" },
    ],
    [
      ...(manages(child)
        ? [{ label: "Rename", icon: "i-mingcute-edit-2-line", kbds: ["F2"], onSelect: () => (renameNext = child) }]
        : []),
      {
        label: "Copy link",
        icon: "i-mingcute-link-line",
        onSelect: () => void copy(child.href ?? `${origin}${dropPath(child)}`, { announce: "Link copied" }),
      },
      ...(manages(child)
        ? [
            {
              label: "Move to folder",
              icon: "i-mingcute-new-folder-line",
              onSelect: () => void moveTo({ drop: child }),
            },
          ]
        : []),
    ],
    ...(reorders.value && ordered.value[0]?.id !== child.id
      ? [
          [
            {
              label: "Move to top",
              icon: "i-mingcute-arrow-to-up-line",
              onSelect: () => void move(child, "top"),
            },
          ],
        ]
      : []),
    ...(trashes(child)
      ? [[{ label: "Move to Trash", icon: "i-mingcute-delete-2-line", onSelect: () => void trash(child) }]]
      : []),
  ]
})
let renameNext: DropSummary | null = null
function menuClosed(event: Event) {
  event.preventDefault()
  if (renameNext) startRename(renameNext)
  else if (menuDrop.value && !document.activeElement?.closest("[role=dialog]")) rowOf(menuDrop.value.id)?.focus()
  renameNext = null
}
async function trash(child: DropSummary) {
  if (!(await remove(child))) return
  if (selected.value === child.id) selected.value = null
  await refreshNuxtData(keys.drop(props.drop.id))
}

const preview = useResizeHandle(useFolderPreviewWidth(), { min: 18, max: 40, initial: 22 })
const previewing = computed(() => Boolean(picked.value && !search.value.trim()))
const listStyle = computed(() =>
  previewing.value
    ? { marginLeft: `max(0px, (100% + ${preview.width.value}rem + 1px - var(--container-5xl)) / 2)` }
    : undefined,
)

function shift(event: KeyboardEvent, step: number) {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-id]") : null
  const at = ordered.value.findIndex((child) => child.id === row?.dataset.id)
  const child = ordered.value[at]
  const beside = ordered.value[at + step]
  if (!reorders.value || !child || !beside) return
  void move(child, step < 0 ? { before: beside.id } : { after: beside.id }).then(() =>
    nextTick(() => rowOf(child.id)?.focus()),
  )
}

function walk(event: KeyboardEvent) {
  if (event.key === "F2") {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-id]") : null
    const child = children.value.find((item) => item.id === row?.dataset.id)
    if (child && manages(child)) {
      event.preventDefault()
      startRename(child)
    }
    return
  }
  if (event.key === "Escape" && selected.value) return void (selected.value = null)
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
  if (!step || !ordered.value.length) return
  event.preventDefault()
  if (event.altKey) return void shift(event, step)
  const at = ordered.value.findIndex((child) => child.id === selected.value)
  const next = Math.min(ordered.value.length - 1, Math.max(0, at === -1 ? 0 : at + step))
  if (wide.value) selected.value = ordered.value[next]!.id
  rowOf(ordered.value[next]!.id)?.focus()
}

const { pending, uploading, uploadFiles, openPicker, isOverDropZone } = useUploads(useTemplateRef("root"), {
  folder: () => props.drop,
  enabled: () => adds.value,
  wide,
  selected,
})
const dropping = computed(() => adds.value && isOverDropZone.value)

useEventListener("paste", (event: ClipboardEvent) => {
  const target = event.target instanceof Element ? event.target : null
  if (!adds.value || target?.closest("input, textarea, [contenteditable]")) return
  const files = [...(event.clipboardData?.files ?? [])]
  if (!files.length) return
  event.preventDefault()
  const stamp = new Date().toLocaleString("sv-SE").replaceAll(":", ".")
  void uploadFiles(
    files.map((file) =>
      /^image\.\w+$/.test(file.name)
        ? new File([file], `Pasted ${stamp}.${file.name.split(".").pop()}`, { type: file.type })
        : file,
    ),
  )
})

async function newDoc() {
  const doc = await createDoc(props.drop)
  if (doc) await navigateTo(`/drops/${doc.id}?edit=1`)
}

async function newBoard() {
  const board = await createBoard(props.drop)
  if (board) await navigateTo(`/drops/${board.id}`)
}
</script>

<template>
  <div
    ref="root"
    class="relative flex min-h-0 flex-1"
    :class="
      dockClearance
        ? '[--folder-dock-clearance:--spacing(28)] sm:[--folder-dock-clearance:--spacing(20)]'
        : '[--folder-dock-clearance:0px]'
    "
  >
    <div class="min-w-0 flex-1 overflow-y-auto scroll-pb-(--folder-dock-clearance)">
      <div
        class="@container/folder-list max-w-5xl px-4 pt-3 sm:px-6 sm:pt-4"
        :class="[previewing ? '' : 'mx-auto', dockClearance ? 'pb-(--folder-dock-clearance)' : 'pb-3 sm:pb-4']"
        :style="listStyle"
      >
        <header class="mb-4">
          <h1 class="text-xl font-semibold text-highlighted">{{ drop.title }}</h1>
          <p v-if="showDescription && drop.note" class="mt-1 max-w-2xl text-sm text-muted" data-folder-description>
            {{ drop.note }}
          </p>
        </header>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <button
            v-if="searchable && palette"
            class="flex h-8 w-full cursor-text items-center gap-2 rounded-md px-2.5 text-sm text-dimmed ring-1 ring-default ring-inset transition-colors hover:bg-elevated/50 hover:text-muted focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:outline-none sm:w-64"
            type="button"
            @click="searchFolder"
          >
            <UIcon class="size-4 shrink-0" name="i-mingcute-search-line" />
            <span class="min-w-0 flex-1 truncate text-left">Search {{ itemCount(children.length) }}</span>
            <UKbd value="/" />
          </button>
          <UInput
            v-else-if="searchable"
            v-model="search"
            aria-label="Search this folder"
            class="w-full sm:w-64"
            icon="i-mingcute-search-line"
            :placeholder="`Search ${itemCount(children.length)}`"
            size="sm"
          />
          <p v-else class="label-mono">{{ itemCount(children.length) }}</p>
          <div v-if="adds || drop.install || canFollow" class="flex flex-wrap items-center gap-1">
            <InboxFollow v-if="canFollow" :folder="drop" />
            <ViewerInstallSkills v-if="drop.install" :install="drop.install" />
            <template v-if="adds">
              <NewMenu
                :folder="addsFolders"
                @board="newBoard"
                @doc="newDoc"
                @folder="newFolder"
                @site="newSite(drop)"
              />
              <UTooltip text="Or paste files, or drop them on the page">
                <UButton
                  color="neutral"
                  icon="i-mingcute-upload-2-line"
                  :label="uploading ? `Uploading ${uploading}…` : 'Upload'"
                  :loading="uploading > 0"
                  size="sm"
                  variant="outline"
                  @click="openPicker()"
                />
              </UTooltip>
            </template>
          </div>
        </div>
        <div
          v-if="labelCounts.length > 1 && !search.trim()"
          aria-label="Filter by label"
          class="mb-3 flex flex-wrap items-center gap-1.5"
          role="group"
        >
          <button
            class="h-[22px] rounded-md px-2 text-xs text-muted ring-1 ring-default ring-inset hover:bg-elevated aria-pressed:bg-accented aria-pressed:text-highlighted"
            :aria-pressed="labelFilter === null"
            type="button"
            @click="labelFilter = null"
          >
            All {{ children.length }}
          </button>
          <button
            v-for="entry in labelCounts"
            :key="entry.label.definitionId"
            class="inline-flex items-center gap-1 rounded-md opacity-70 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) aria-pressed:opacity-100"
            :aria-pressed="labelFilter === entry.label.definitionId"
            type="button"
            @click="labelFilter = labelFilter === entry.label.definitionId ? null : entry.label.definitionId"
          >
            <DropLabelChip :label="{ ...entry.label, id: entry.label.key }" />
            <span class="text-xs text-muted tabular-nums">{{ entry.count }}</span>
          </button>
        </div>
        <ul v-if="search.trim() && pending.length" aria-label="Uploading" class="-mx-2 mb-3 flex flex-col gap-px">
          <DropUpload v-for="item in pending" :key="item.key" class="px-2 py-1.5" layout="row" :upload="item" />
        </ul>
        <ViewerFolderResults v-if="search.trim()" :folder="drop.id" :public-view="publicView" :query="search" />
        <div
          v-else-if="!children.length && !uploading"
          class="rounded-lg border border-dashed border-default px-6 py-16 text-center"
        >
          <UIcon name="i-mingcute-folder-open-line" class="size-6 text-dimmed" />
          <p class="mt-3 font-medium text-highlighted">Nothing in this folder yet</p>
          <p class="mx-auto mt-1 max-w-sm text-sm text-muted">
            {{ adds ? "Drop or paste files here, upload them, ask" : "Ask" }} your agent to publish into
            {{ drop.title }}, or move a drop here with Move to folder in its menu.
          </p>
        </div>
        <template v-else>
          <div class="folder-table -mx-2">
            <div aria-hidden="true" class="folder-row border-b border-default px-2 pb-1.5 text-xs text-dimmed">
              <span class="folder-secondary">ID</span>
              <span />
              <span>Name</span>
              <span class="folder-secondary">{{ wherePlaces ? "Where" : "Kind" }}</span>
              <span class="text-right">Updated</span>
            </div>
            <UContextMenu :content="{ onCloseAutoFocus: menuClosed }" :external-icon="false" :items="menu">
              <ul
                ref="list"
                :aria-label="`In ${drop.title}`"
                class="folder-row mt-1 gap-y-px"
                @contextmenu.capture="aim"
                @dragend="dragEnd"
                @dragenter="keepFromUpload"
                @dragleave="keepFromUpload"
                @dragover="dragOver"
                @dragstart="dragStart"
                @drop="dragDrop"
                @focusin="warm.focusin"
                @keydown="walk"
                @pointerdown="warm.pointerdown"
                @pointerleave="warm.pointerleave"
                @pointerover="warm.pointerover"
              >
                <DropUpload
                  v-for="item in pending"
                  :key="item.key"
                  class="col-span-full px-2 py-1.5"
                  layout="row"
                  :upload="item"
                />
                <template v-for="group in groups" :key="group.domain">
                  <li
                    v-if="group.domain"
                    class="col-span-full px-2 pt-4 pb-1 text-xs font-medium text-muted first:pt-1"
                    data-domain
                    role="presentation"
                  >
                    {{ group.domain }}
                  </li>
                  <li
                    v-for="child in group.items"
                    :key="child.id"
                    class="folder-row"
                    :class="[
                      dragging === child.id && 'opacity-50',
                      over?.id === child.id &&
                        dragging !== child.id &&
                        (over.after
                          ? 'shadow-[inset_0_-2px_0_0_var(--ui-border-inverted)]'
                          : 'shadow-[inset_0_2px_0_0_var(--ui-border-inverted)]'),
                    ]"
                    :data-row="child.id"
                    :draggable="reorders && renaming !== child.id"
                  >
                    <div
                      v-if="renaming === child.id"
                      class="folder-row rounded-md bg-accented/70 px-2 py-1.5"
                      :data-id="child.id"
                    >
                      <ViewerFolderCells :item="child" :linked="isLinked(child)" :meta="meta(child)">
                        <ViewerRename
                          :label="`Rename ${child.title}`"
                          :title="child.title"
                          @done="renamed(child, $event)"
                        />
                      </ViewerFolderCells>
                    </div>
                    <NuxtLink
                      v-else
                      :aria-current="picked?.id === child.id ? 'true' : undefined"
                      class="folder-row rounded-md px-2 py-1.5 outline-none select-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) focus-visible:ring-inset"
                      :class="picked?.id === child.id ? 'bg-accented/70' : 'hover:bg-elevated'"
                      :data-id="child.id"
                      draggable="false"
                      :rel="outside(child) ? 'noopener noreferrer' : undefined"
                      :target="outside(child) ? '_blank' : undefined"
                      :to="to(child)"
                      @click.capture="pick($event, child)"
                    >
                      <ViewerFolderCells :item="child" :linked="isLinked(child)" :meta="meta(child)">
                        <span class="block truncate text-sm font-medium text-highlighted">
                          <span data-name>{{ nameOf(child) }}</span>
                        </span>
                        <ViewerFolderStatus v-if="statusOf(child)" :status="statusOf(child)!" />
                        <span v-else-if="child.harness" class="flex min-w-0 items-center gap-1 text-xs">
                          <AgentIcon class="size-3" :kind="child.actorKind" :name="child.harness" />
                          <span class="truncate text-muted"
                            >{{ child.harness }}<span class="text-dimmed"> via {{ child.actorName }}</span></span
                          >
                        </span>
                      </ViewerFolderCells>
                    </NuxtLink>
                  </li>
                </template>
              </ul>
            </UContextMenu>
          </div>
          <ViewerFolderComments v-if="me" :folder="drop.id" :public-view="publicView" />
        </template>
      </div>
    </div>
    <template v-if="picked && previewing">
      <div
        aria-label="Resize the preview"
        aria-orientation="vertical"
        :aria-valuemax="40"
        :aria-valuemin="18"
        :aria-valuenow="preview.width.value"
        class="group relative z-10 w-px shrink-0 cursor-col-resize bg-(--ui-border) outline-none after:absolute after:inset-y-0 after:-left-1.5 after:w-3 hover:bg-(--ui-border-inverted)/40 focus-visible:bg-(--ui-border-inverted)"
        role="separator"
        tabindex="0"
        v-bind="preview.handle"
      />
      <aside
        aria-label="Preview"
        class="flex max-w-[calc(100%-16rem)] shrink-0 overflow-x-auto pb-(--folder-dock-clearance)"
      >
        <ViewerFolderPreview
          :key="picked.id"
          :child="picked"
          :public-view
          :renames="manages(picked)"
          :title="nameOf(picked)"
          :to="to(picked)"
          :width="preview.width.value"
          @close="selected = null"
          @rename="renamed(picked, $event)"
        />
      </aside>
    </template>
    <div
      v-if="dropping"
      class="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-lg border-2 border-dashed border-inverted bg-default/85"
    >
      <p class="flex items-center gap-2 text-sm font-medium text-highlighted">
        <UIcon name="i-mingcute-upload-2-line" class="size-4" />
        Drop to add to {{ drop.title }}
      </p>
    </div>
  </div>
</template>
