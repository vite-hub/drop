<script setup lang="ts">
import { defaultShare, SHARE_LABELS } from "#shared/share"
import type { DropdownMenuItem } from "~/utils/controls"

const emit = defineEmits<{ navigate: [] }>()
const { upload, createFolder, newSite, createDoc, createBoard } = useDropActions()
const folderDialog = useFolderDialog()
const { data: me } = useMe()
const route = useRoute()
const trigger = useTemplateRef<HTMLButtonElement>("trigger")
let dialogAfterMenu: (() => Promise<void>) | undefined

function menuClosed(event: Event) {
  const open = dialogAfterMenu
  if (!open) return
  dialogAfterMenu = undefined
  event.preventDefault()
  trigger.value?.focus()
  void open()
}

const picker = useFileDialog({ multiple: false, reset: true })
picker.onChange(async (files) => {
  const made = files?.[0] && (await upload(files[0]))
  if (made) await navigateTo(`/drops/${made.id}`)
})

async function newFolder() {
  const offerTeam = me.value?.mode === "team" && me.value.role === "admin"
  const input = await folderDialog({ offerTeam, team: offerTeam && route.query.tab === "with-me" })
  const folder =
    input && (await createFolder(input.title, undefined, { description: input.description, team: input.team }))
  if (folder) await navigateTo(`/drops/${folder.id}`)
}

const access = computed(() => me.value && SHARE_LABELS[defaultShare(me.value.mode, me.value.publicLinkDays)])
const items = computed<DropdownMenuItem[][]>(() => [
  [
    ...(access.value ? [{ type: "label" as const, label: `New drops · ${access.value}` }] : []),
    { label: "Folder", icon: "i-mingcute-folder-line", onSelect: () => (dialogAfterMenu = newFolder) },
    {
      label: "Doc",
      icon: KIND_ICONS.markdown,
      onSelect: async () => {
        const doc = await createDoc()
        if (doc) await navigateTo(`/drops/${doc.id}?edit=1`)
      },
    },
    {
      label: "Board",
      icon: "i-mingcute-drawing-board-line",
      onSelect: async () => {
        const board = await createBoard()
        if (board) await navigateTo(`/drops/${board.id}`)
      },
    },
    { label: "Site review", icon: "i-mingcute-globe-line", onSelect: () => (dialogAfterMenu = newSite) },
  ],
  [{ label: "New message", icon: "i-mingcute-edit-2-line", to: "/inbox?compose=1", onSelect: () => emit("navigate") }],
  [{ label: "Upload a file", icon: "i-mingcute-upload-2-line", onSelect: () => picker.open() }],
])
</script>

<template>
  <DeferredMenu :items="items" :content="{ align: 'start', side: 'right', onCloseAutoFocus: menuClosed }">
    <UiTooltip text="New drop">
      <button
        ref="trigger"
        aria-label="New drop"
        class="relative grid size-6 cursor-pointer place-items-center rounded-sm text-dimmed before:absolute before:-inset-1 hover:bg-accented hover:text-highlighted"
        type="button"
      >
        <Icon class="size-4" name="i-mingcute-add-line" />
      </button>
    </UiTooltip>
  </DeferredMenu>
</template>
