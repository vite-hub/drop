<script setup lang="ts">
import { InlineEdit } from "vite-hub/ui"
import "vite-hub/ui/styles/core.css"
import { appLocation, appPageFor, pageUrl } from "#shared/project-url"
import type { DropSummary, Viewer } from "#shared/types"

const props = defineProps<{ drop: DropSummary }>()
const emit = defineEmits<{ navigate: [] }>()
const route = useRoute()
const open = useTreeOpen()
const pages = computed(() => appPages(props.drop.paths ?? []))
const file = computed(() => {
  const at = appLocation(textValue(route.query.path))
  return at ? appPageFor(pages.value, at) : (textValue(route.query.file) ?? "index.html")
})
const here = computed(() => route.path === `/drops/${props.drop.id}`)
const expandable = computed(
  () => props.drop.kind === "app" || (props.drop.kind === "folder" && Boolean(props.drop.items)),
)
const expanded = computed(() => open.value[props.drop.id] ?? here.value)

const { data: me } = useNuxtData<Viewer | null>(keys.me)
const changeable = computed(() => !props.drop.owner && (!props.drop.teamFolder || me.value?.role === "admin"))
const { rename, remove } = useDropActions()
const rowEl = useTemplateRef<HTMLElement>("rowEl")
const editEl = useTemplateRef<HTMLElement>("editEl")
const editor = useTemplateRef("editor")
const renaming = ref(false)
let renameAfterMenu = false
async function startRename() {
  if (!changeable.value) return
  renaming.value = true
  await nextTick()
  editor.value?.focus()
}
function menuClosed(event: Event) {
  if (!renameAfterMenu) return
  renameAfterMenu = false
  event.preventDefault()
  void startRename()
}
async function saveTitle(title: string) {
  if (!(await rename(props.drop, title))) throw new Error("Couldn't rename it")
}
function stopRename() {
  const focused = editEl.value?.contains(document.activeElement)
  renaming.value = false
  if (focused) void nextTick(() => rowEl.value?.querySelector("a")?.focus())
}
async function submitRename(event: KeyboardEvent) {
  if (event.isComposing || !(event.target instanceof HTMLInputElement)) return
  event.preventDefault()
  event.stopPropagation()
  if ((await editor.value?.commit()) && renaming.value) stopRename()
}
async function leaveRename(event: FocusEvent) {
  const field = event.currentTarget
  if (!(field instanceof HTMLElement) || (event.relatedTarget instanceof Node && field.contains(event.relatedTarget)))
    return
  await nextTick()
  if (!field.hasAttribute("data-dirty") && field.dataset.status === "idle") renaming.value = false
}
const menu = [
  [
    {
      label: "Rename",
      icon: "i-mingcute-pencil-line",
      kbds: ["F2"],
      onSelect: () => {
        renameAfterMenu = true
      },
    },
    { label: "Move to Trash", icon: "i-mingcute-delete-2-line", onSelect: () => void remove(props.drop) },
  ],
]

const row = "group flex min-w-0 items-center gap-2 rounded-md pl-2 pr-1 text-sm transition-colors"
const idle = "text-muted hover:bg-accented/60 hover:text-highlighted"
const active = "bg-accented text-highlighted"
const reveal = "hidden group-hover:grid group-focus-within:grid data-[state=open]:grid pointer-coarse:grid"
</script>

<template>
  <li>
    <div
      ref="rowEl"
      :class="[row, renaming ? 'min-h-7' : 'h-7', here && !(expandable && file) ? active : idle]"
      @keydown.f2.prevent="startRename"
    >
      <div v-if="renaming" ref="editEl" class="flex min-w-0 flex-1 items-center gap-2">
        <Icon
          :name="drop.kind === 'folder' && expanded ? 'i-mingcute-folder-open-line' : KIND_ICONS[drop.kind]"
          class="size-4 shrink-0 text-dimmed"
        />
        <InlineEdit
          ref="editor"
          class="min-w-0 flex-1"
          :model-value="drop.title"
          :save="saveTitle"
          label="Name"
          :maxlength="160"
          required
          select-on-focus
          @save="stopRename"
          @cancel="stopRename"
          @keydown.enter.capture="submitRename"
          @focusout="leaveRename"
        />
      </div>
      <NuxtLink
        v-else
        class="flex h-full min-w-0 flex-1 items-center gap-2"
        :to="`/drops/${drop.id}`"
        @click="emit('navigate')"
      >
        <Icon
          :name="drop.kind === 'folder' && expanded ? 'i-mingcute-folder-open-line' : KIND_ICONS[drop.kind]"
          class="size-4 shrink-0 text-dimmed"
        />
        <span class="truncate" :title="drop.title">{{ drop.title }}</span>
      </NuxtLink>
      <DeferredMenu
        v-if="changeable"
        :content="{ align: 'start', side: 'right', onCloseAutoFocus: menuClosed }"
        :items="menu"
      >
        <button
          :aria-label="`Actions for ${drop.title}`"
          class="size-5 shrink-0 cursor-pointer place-items-center rounded-sm text-dimmed hover:bg-accented hover:text-highlighted"
          :class="reveal"
          type="button"
        >
          <Icon name="i-mingcute-more-1-fill" class="size-3.5" />
        </button>
      </DeferredMenu>
      <button
        v-if="expandable"
        :aria-expanded="expanded"
        :aria-label="`${expanded ? 'Collapse' : 'Expand'} ${drop.title}`"
        class="grid size-5 shrink-0 cursor-pointer place-items-center rounded-sm text-dimmed hover:bg-accented hover:text-highlighted"
        type="button"
        @click="open[drop.id] = !expanded"
      >
        <Icon
          name="i-mingcute-right-line"
          class="size-3.5 motion-safe:transition-transform duration-150"
          :class="expanded && 'rotate-90'"
        />
      </button>
    </div>
    <ul v-if="expandable && expanded" class="ml-3.5 flex flex-col gap-px border-l border-default py-0.5 pl-2">
      <DropTreeChildren v-if="drop.kind === 'folder'" :id="drop.id" @navigate="emit('navigate')" />
      <template v-else>
        <li v-for="path in pages" :key="path">
          <NuxtLink
            :class="[
              'flex h-7 min-w-0 items-center gap-2 rounded-md px-2 font-mono text-xs transition-colors',
              here && file === path ? active : idle,
            ]"
            :to="{ path: `/drops/${drop.id}`, query: path === 'index.html' ? {} : { path: pageUrl(path) } }"
            @click="emit('navigate')"
          >
            <span class="truncate">{{ path }}</span>
          </NuxtLink>
        </li>
      </template>
    </ul>
  </li>
</template>
