<script setup lang="ts">
import { breakpointsTailwind } from "@vueuse/core"
import * as v from "valibot"
import { TRASH_DAYS } from "#shared/expiry"
import type { DropSummary } from "#shared/types"

definePageMeta({
  middleware: (to) => {
    void useDrops()
    usePinned()
    if (to.query.tab === "trash") useTrash()
    useUsage()
  },
})

useSeoMeta({ title: "Drops" })
const route = useRoute("drops")
const place = computed(() => (route.query.tab === "trash" ? "trash" : route.query.tab === "with-me" ? "with-me" : null))
const { data: drops, status, error, refresh } = useDrops()
const { remove, restore, deleteForever, emptyTrash, emptyingTrash, createFolder, newSite } = useDropActions()
const folderDialog = useFolderDialog()
const { data: me } = useMe()
const team = computed(() => me.value?.mode === "team")
const {
  data: trash,
  status: trashStatus,
  execute: loadTrash,
} = useApi<DropSummary[]>("/api/drops", {
  key: keys.trash,
  query: { trash: "1", omit: "assets" },
  default: () => [],
  immediate: place.value === "trash",
})
const { data: pinned, status: pinnedStatus, error: pinnedError, refresh: refreshPinned } = usePinned()
const {
  data: shared,
  status: sharedStatus,
  execute: loadShared,
} = useApi<DropSummary[]>("/api/drops", {
  key: keys.sharedWithMe,
  query: { shared: "1" },
  default: () => [],
  immediate: place.value === "with-me",
})
watch(place, (tab) => {
  if (tab === "trash" && trashStatus.value === "idle") void loadTrash()
  if (tab === "with-me" && sharedStatus.value === "idle") void loadShared()
})
const withMe = computed(() => (team.value ? shared.value : shared.value.filter((drop) => !drop.team)))
const getStartedHidden = useGetStartedHidden()

const view = useDropsView()
const layout = useDropsLayout()
const VIEWS = [
  { value: "pinned", label: "Pinned", icon: "i-mingcute-pin-line" },
  { value: "recent", label: "Recent", icon: "i-mingcute-time-line" },
  { value: "folders", label: "Folders", icon: "i-mingcute-folder-line" },
  { value: "trash", label: "Trash", icon: "i-mingcute-delete-2-line" },
] as const
const current = computed(() => place.value ?? view.value)
function show(value: (typeof VIEWS)[number]["value"]) {
  if (value !== "trash") view.value = value
  void navigateTo({ query: { tab: value === "trash" ? "trash" : undefined } }, { replace: true })
}

const SearchQuery = v.object({ q: v.fallback(v.string(), ""), kind: v.fallback(v.string(), "") })
const searchQuery = computed(() => v.parse(SearchQuery, route.query))
const query = computed(() => searchQuery.value.q.trim())
const kind = computed(() => searchQuery.value.kind)
const searching = computed(() => Boolean(query.value || kind.value) && !place.value)
const showingPinned = computed(() => current.value === "pinned" && !searching.value)
const {
  data: found,
  status: searchStatus,
  execute: search,
} = useApi<DropSummary[]>("/api/drops", {
  key: keys.dropSearch,
  query: computed(() => ({ omit: "assets", q: query.value || undefined, kind: kind.value || undefined })),
  default: () => [],
  immediate: searching.value,
  watch: false,
})
watch([query, kind], () => searching.value && void search())
const clearSearch = () =>
  void navigateTo({ query: { ...route.query, q: undefined, kind: undefined } }, { replace: true })
const openPalette = usePaletteOpener()
defineShortcuts({ "/": () => openPalette(query.value ? `${query.value} ` : "") })

const visible = computed(() => {
  if (place.value === "trash") return trash.value
  if (place.value === "with-me") return withMe.value
  if (searching.value) return found.value
  if (view.value === "pinned") return pinned.value
  if (view.value === "recent") return drops.value
  return [
    ...drops.value.filter((drop) => drop.kind === "folder"),
    ...drops.value.filter((drop) => drop.kind !== "folder"),
  ]
})

const ROWS = 24
const shown = ref(ROWS)
watch([current, query, kind], () => (shown.value = ROWS))
const more = useTemplateRef("more")
useIntersectionObserver(more, ([entry]) => {
  if (entry?.isIntersecting) shown.value += ROWS
})

const now = useRelativeNow()
const mounted = useMounted()
const groups = computed(() => {
  const list = visible.value.slice(0, shown.value)
  if (current.value === "pinned" && !searching.value) return list.length ? [{ label: "", drops: list }] : []
  if (current.value === "folders" && !searching.value) {
    const folders = list.filter((drop) => drop.kind === "folder")
    const rest = list.filter((drop) => drop.kind !== "folder")
    return [
      ...(folders.length ? [{ label: "Folders", drops: folders }] : []),
      ...(rest.length ? [{ label: "Drops", drops: rest }] : []),
    ]
  }
  const timeZone = mounted.value ? undefined : "UTC"
  const label = (at: number) => dayGroup(at, now.value, timeZone)
  const out: Array<{ label: string; drops: DropSummary[] }> = []
  for (const drop of list) {
    const name = label(place.value === "trash" ? (drop.trashedAt ?? drop.updatedAt) : drop.updatedAt)
    const last = out.at(-1)
    if (last?.label === name) last.drops.push(drop)
    else out.push({ label: name, drops: [drop] })
  }
  return out
})
const order = computed(() => groups.value.flatMap((group) => group.drops))

const wide = useBreakpoints(breakpointsTailwind, { ssrWidth: 1280 }).greaterOrEqual("lg")
const selected = ref<string | null>(null)
const picked = computed(() =>
  wide.value ? order.value.find((drop) => drop.id === selected.value && drop.kind === "folder") : undefined,
)
watch(current, () => (selected.value = null))
function pick(event: MouseEvent, drop: DropSummary) {
  if (
    drop.kind !== "folder" ||
    !wide.value ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.button !== 0 ||
    !event.detail
  )
    return
  event.preventDefault()
  if (event.detail > 1) return void navigateTo(`/drops/${drop.id}`)
  selected.value = drop.id
}
const list = useTemplateRef("list")
const warm = useWarmRows((id) => {
  const drop = order.value.find((item) => item.id === id)
  if (drop && drop.kind !== "folder") warmDrop(drop)
})
function walk(event: KeyboardEvent) {
  if (event.key === "Escape" && selected.value) return void (selected.value = null)
  const across = layout.value === "grid" ? columns() : 1
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[event.key]
  if (!step || !order.value.length) return
  event.preventDefault()
  const at = order.value.findIndex((drop) => drop.id === selected.value)
  const next = order.value[Math.min(order.value.length - 1, Math.max(0, at === -1 ? 0 : at + step))]!
  if (wide.value) selected.value = next.id
  list.value?.querySelector<HTMLElement>(`[data-id="${next.id}"] a`)?.focus()
}
function columns() {
  const cards = [...(list.value?.querySelectorAll<HTMLElement>("ul[data-grid] > li") ?? [])]
  const top = cards[0]?.offsetTop
  return Math.max(1, cards.filter((card) => card.offsetTop === top).length)
}
async function trashOne(drop: DropSummary) {
  if ((await remove(drop)) && selected.value === drop.id) selected.value = null
}

const preview = useResizeHandle(useFolderPreviewWidth(), { min: 18, max: 40, initial: 22 })

const canUpload = () => !place.value
const { pending, uploading, openPicker, isOverDropZone } = useUploads(useTemplateRef("root"), {
  enabled: canUpload,
  wide,
  selected,
})
const showsUploads = computed(() => uploading.value > 0 && canUpload() && !searching.value)
const dropping = computed(() => isOverDropZone.value && canUpload())

async function newTeamFolder() {
  const input = await folderDialog({ offerTeam: true, team: true })
  if (input) await createFolder(input.title, undefined, { description: input.description, team: input.team })
}
</script>

<template>
  <WorkspacePanel id="drops" :ui="{ body: 'p-0 sm:p-0 gap-0 overflow-hidden' }">
    <template #body>
      <div ref="root" class="relative flex min-h-0 flex-1">
        <div class="min-w-0 flex-1 overflow-y-auto">
          <div class="px-4 pt-4 pb-24 lg:px-8 lg:pt-6">
            <div class="mb-6 flex flex-wrap items-center gap-2">
              <SidebarExpand />
              <h1 v-if="place === 'with-me'" class="text-sm font-medium text-highlighted">
                {{ team ? "Team" : "Shared with me" }}
                <span class="ml-1 font-mono text-xs font-normal text-muted tabular-nums">{{ withMe.length }}</span>
              </h1>
              <div v-else class="flex gap-0.5 rounded-lg bg-elevated p-0.5" role="radiogroup" aria-label="View">
                <button
                  v-for="item in VIEWS"
                  :key="item.value"
                  :aria-checked="current === item.value && !searching"
                  class="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
                  :class="
                    current === item.value && !searching
                      ? 'bg-default text-highlighted shadow-[0_0_0_1px_rgb(0_0_0/.05),0_1px_2px_rgb(0_0_0/.08)] dark:shadow-[0_0_0_1px_rgb(255_255_255/.09)]'
                      : 'text-toned hover:text-highlighted'
                  "
                  role="radio"
                  type="button"
                  @click="show(item.value)"
                >
                  <Icon :name="item.icon" class="size-4" />
                  {{ item.label }}
                  <span
                    v-if="item.value === 'trash' && trash.length"
                    class="font-mono text-xs text-muted tabular-nums"
                    >{{ trash.length }}</span
                  >
                </button>
              </div>
              <span
                v-if="searching"
                class="flex h-8 items-center gap-1.5 rounded-lg bg-elevated pr-1 pl-2.5 text-sm text-muted"
              >
                Matching <span class="font-medium text-highlighted">“{{ query || kind }}”</span>
                <span class="font-mono text-xs tabular-nums">{{
                  searchStatus === "pending" ? "…" : found.length
                }}</span>
                <UiButton
                  aria-label="Clear the search"
                  icon="i-mingcute-close-line"
                  size="xs"
                  variant="ghost"
                  @click="clearSearch"
                />
              </span>
              <span class="flex-1" />
              <UiButton
                v-if="place === 'trash' && trash.length"
                color="error"
                icon="i-mingcute-delete-2-line"
                label="Empty Trash"
                :loading="emptyingTrash"
                size="sm"
                variant="ghost"
                @click="emptyTrash(trash.length)"
              />
              <UiButton
                v-if="place === 'with-me' && team && me?.role === 'admin' && withMe.length"
                icon="i-mingcute-new-folder-line"
                label="New team folder"
                size="sm"
                variant="ghost"
                @click="newTeamFolder"
              />
              <div
                v-if="place !== 'trash'"
                class="flex gap-0.5 rounded-lg bg-elevated p-0.5"
                role="radiogroup"
                aria-label="Layout"
              >
                <UiTooltip
                  v-for="item in ['grid', 'list'] as const"
                  :key="item"
                  :text="item === 'grid' ? 'Cards' : 'List'"
                >
                  <button
                    :aria-checked="layout === item"
                    :aria-label="item === 'grid' ? 'Cards' : 'List'"
                    class="grid h-7 w-8 cursor-pointer place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
                    :class="
                      layout === item
                        ? 'bg-default text-highlighted shadow-[0_0_0_1px_rgb(0_0_0/.05),0_1px_2px_rgb(0_0_0/.08)] dark:shadow-[0_0_0_1px_rgb(255_255_255/.09)]'
                        : 'text-muted hover:text-highlighted'
                    "
                    role="radio"
                    type="button"
                    @click="layout = item"
                  >
                    <Icon
                      :name="item === 'grid' ? 'i-mingcute-grid-line' : 'i-mingcute-list-check-line'"
                      class="size-4"
                    />
                  </button>
                </UiTooltip>
              </div>
              <LazyInboxPopover />
            </div>

            <p v-if="place === 'trash' && trash.length" class="-mt-2 mb-6 text-sm text-muted">
              Deleted and expired drops stay here {{ TRASH_DAYS }} days, then they're gone for good.
            </p>

            <ul
              v-if="
                place === 'trash'
                  ? (trashStatus === 'idle' || trashStatus === 'pending') && !trash.length
                  : place === 'with-me'
                    ? (sharedStatus === 'idle' || sharedStatus === 'pending') && !withMe.length
                    : showingPinned
                      ? (pinnedStatus === 'idle' || pinnedStatus === 'pending') && !pinned.length
                      : status === 'pending' && !drops.length
              "
              aria-hidden="true"
              class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-4 gap-y-6"
            >
              <li v-for="index in 8" :key="index">
                <UiSkeleton class="aspect-[16/10] w-full rounded-xl" />
                <UiSkeleton class="mt-3 h-4 w-40 max-w-full" />
                <UiSkeleton class="mt-1.5 h-3 w-28 max-w-full" />
              </li>
            </ul>

            <div
              v-else-if="showingPinned ? pinnedError : error"
              class="rounded-lg border border-dashed border-default px-6 py-16 text-center"
              role="alert"
            >
              <Icon name="i-mingcute-warning-line" class="size-6 text-error" />
              <p class="mt-3 font-medium text-highlighted">
                {{ showingPinned ? "Couldn't load your pins" : "Couldn't load your drops" }}
              </p>
              <UiButton
                class="mt-5"
                label="Try again"
                variant="outline"
                @click="showingPinned ? refreshPinned() : refresh()"
              />
            </div>

            <div
              v-else-if="place === 'trash' && !trash.length"
              class="rounded-lg border border-dashed border-default px-6 py-16 text-center"
            >
              <Icon name="i-mingcute-delete-2-line" class="size-6 text-dimmed" />
              <p class="mt-3 font-medium text-highlighted">The Trash is empty</p>
              <p class="mx-auto mt-1 max-w-sm text-sm text-muted">
                Deleted and expired drops stay here for {{ TRASH_DAYS }} days, then they're gone for good.
              </p>
            </div>

            <div
              v-else-if="place === 'with-me' && !withMe.length"
              class="rounded-lg border border-dashed border-default px-6 py-16 text-center"
            >
              <Icon
                :name="team ? 'i-mingcute-group-2-line' : 'i-mingcute-folder-open-line'"
                class="size-6 text-dimmed"
              />
              <p class="mt-3 font-medium text-highlighted">
                {{ team ? "No team folders yet" : "Nothing shared with you yet" }}
              </p>
              <p class="mx-auto mt-1 max-w-sm text-sm text-pretty text-muted">
                {{
                  team
                    ? me?.role === "admin"
                      ? "Make one per kind of thing, like meeting notes. Agents file drops by its description."
                      : "Folders your admins make, and what teammates drop for the team, show up here."
                    : "Public links you open while signed in show up here."
                }}
              </p>
              <UiButton
                v-if="team && me?.role === 'admin'"
                class="mt-5"
                icon="i-mingcute-new-folder-line"
                label="New team folder"
                @click="newTeamFolder"
              />
            </div>

            <GetStarted
              v-else-if="!place && !searching && !showingPinned && !drops.length && !getStartedHidden && !uploading"
              :drops="drops"
              @site="newSite()"
              @upload="openPicker()"
            />

            <div
              v-else-if="!place && !searching && !showingPinned && !drops.length && !uploading"
              class="rounded-lg border border-dashed border-default px-6 py-16 text-center"
            >
              <Icon name="i-mingcute-layers-line" class="size-6 text-dimmed" />
              <p class="mt-3 font-medium text-highlighted">Nothing dropped yet</p>
              <p class="mx-auto mt-1 max-w-sm text-sm text-muted">
                Plans, specs, and small apps from your agents land here. You can drop a file on this page too.
              </p>
              <div class="mt-5 flex justify-center gap-2">
                <UiButton label="Connect an agent" to="/agents" />
                <UiButton icon="i-mingcute-upload-2-line" label="Upload" variant="outline" @click="openPicker()" />
              </div>
            </div>

            <div
              v-else-if="showingPinned && pinnedStatus === 'success' && !pinned.length && !showsUploads"
              class="mb-8 rounded-lg border border-dashed border-default px-6 py-16 text-center"
            >
              <Icon name="i-mingcute-pin-line" class="size-6 text-dimmed" />
              <p class="mt-3 font-medium text-highlighted">Nothing pinned yet</p>
              <p class="mx-auto mt-1 max-w-sm text-sm text-pretty text-muted">
                Pin a drop from a card's menu, its page, or ⌘K.
              </p>
              <UiButton class="mt-5" label="See recent drops" variant="outline" @click="show('recent')" />
            </div>

            <p v-else-if="!visible.length && !showsUploads" class="py-16 text-center text-sm text-muted">
              {{ searching && searchStatus === "pending" ? "Searching…" : "No drops match." }}
            </p>

            <GetStarted
              v-if="!place && !searching && drops.length"
              :drops="drops"
              @site="newSite()"
              @upload="openPicker()"
            />

            <section v-if="showsUploads" class="mb-8">
              <h2 class="label-mono mb-3">Uploading</h2>
              <ul v-if="layout === 'grid'" class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-4 gap-y-6">
                <DropUpload v-for="item in pending" :key="item.key" layout="card" :upload="item" />
              </ul>
              <ul v-else>
                <DropUpload
                  v-for="item in pending"
                  :key="item.key"
                  class="-mx-2 h-10 px-2"
                  layout="line"
                  :upload="item"
                />
              </ul>
            </section>

            <div
              v-if="visible.length"
              ref="list"
              @focusin="warm.focusin"
              @keydown="walk"
              @pointerdown="warm.pointerdown"
              @pointerleave="warm.pointerleave"
              @pointerover="warm.pointerover"
            >
              <section v-for="group in groups" :key="group.label" class="mb-8">
                <h2 v-if="group.label" class="label-mono mb-3">{{ group.label }}</h2>
                <ul
                  v-if="place === 'trash'"
                  class="divide-y divide-default overflow-hidden rounded-lg border border-default"
                >
                  <DropRow
                    v-for="drop in group.drops"
                    :key="drop.id"
                    :drop="drop"
                    @delete="remove(drop)"
                    @delete-forever="deleteForever(drop)"
                    @restore="restore(drop)"
                  />
                </ul>
                <ul
                  v-else-if="layout === 'grid'"
                  class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-4 gap-y-6"
                  data-grid
                >
                  <DropCard
                    v-for="drop in group.drops"
                    :key="drop.id"
                    :drop="drop"
                    :in-team="place === 'with-me' && team"
                    :selected="picked?.id === drop.id"
                    @delete="trashOne(drop)"
                    @pick="pick($event, drop)"
                  />
                </ul>
                <ul v-else>
                  <DropLine
                    v-for="drop in group.drops"
                    :key="drop.id"
                    :drop="drop"
                    :in-team="place === 'with-me' && team"
                    :selected="picked?.id === drop.id"
                    @delete="trashOne(drop)"
                    @pick="pick($event, drop)"
                  />
                </ul>
              </section>
            </div>
            <div v-if="visible.length > shown" ref="more" class="flex justify-center">
              <UiButton
                :label="`Show ${Math.min(ROWS, visible.length - shown)} more`"
                variant="ghost"
                @click="shown += ROWS"
              />
            </div>
          </div>
        </div>

        <template v-if="picked">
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
          <aside aria-label="Preview" class="flex max-w-[calc(100%-16rem)] shrink-0 overflow-x-auto">
            <LazyViewerFolderPreview
              :key="picked.id"
              :child="picked"
              :title="picked.title"
              :to="`/drops/${picked.id}`"
              :width="preview.width.value"
              @close="selected = null"
            />
          </aside>
        </template>

        <div
          v-if="dropping"
          class="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-lg border-2 border-dashed border-inverted bg-default/85"
        >
          <p class="flex items-center gap-2 text-sm font-medium text-highlighted">
            <Icon name="i-mingcute-upload-2-line" class="size-4" />
            Drop to upload
          </p>
        </div>
      </div>
    </template>
  </WorkspacePanel>
</template>
