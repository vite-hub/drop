<script setup lang="ts">
import { Placeholder } from "@tiptap/extension-placeholder"
import { Editor, Extension } from "@tiptap/vue-3"
import { createEditorCodec } from "comark-ui/editor"
import { LIVE_EDITOR_KIT } from "#shared/live-editor"
import type { DraftPlace } from "~/composables/useViewerFrame"
import "comark-ui/typeset.css"
import "#shared/typeset.css"

const props = defineProps<{
  source: string
  place: DraftPlace
  storageKey: string
  saving: boolean
}>()
const emit = defineEmits<{ commit: [markdown: string]; discard: []; size: [height: number] }>()

const refuseFiles = () => false
const codec = createEditorCodec({ kit: { starterKit: { ...LIVE_EDITOR_KIT.starterKit, undoRedo: {} } } })
const root = useTemplateRef<HTMLElement>("root")
const editor = shallowRef<Editor>()
const height = ref(0)
let committing: Promise<boolean> | undefined
let hasText = Boolean(props.source.trim())
let baseline = ""
let storing: ReturnType<typeof setTimeout> | undefined

const readStored = () => {
  try {
    return localStorage.getItem(props.storageKey)
  } catch {
    return null
  }
}
const markdownOf = async (current: Editor) => (await codec.toMarkdown(current.getJSON())).trim()

async function store(current: Editor) {
  const markdown = await markdownOf(current)
  try {
    if (markdown && markdown !== baseline) localStorage.setItem(props.storageKey, markdown)
    else localStorage.removeItem(props.storageKey)
  } catch {}
}

async function save() {
  const current = editor.value
  if (!current || props.saving) return hasText
  const markdown = await markdownOf(current)
  const notes = markdown === baseline ? props.source.trim() : markdown
  hasText = Boolean(notes)
  emit("commit", notes)
  return hasText
}
const commit = () => (committing ??= save().finally(() => (committing = undefined)))

const DraftKeys = Extension.create({
  name: "dropDraftKeys",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor: current }) => {
        if (current.isActive("codeBlock")) return false
        void commit()
        return true
      },
      "Mod-Enter": ({ editor: current }) => current.commands.splitListItem("listItem") || current.commands.splitBlock(),
      Escape: () => {
        emit("discard")
        return true
      },
    }
  },
})

const away = (active: Element | null) =>
  !root.value?.contains(active) &&
  !active?.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-reka-popper-content-wrapper]')

onMounted(async () => {
  const original = await codec.fromMarkdown(props.source)
  baseline = (await codec.toMarkdown(original)).trim()
  const stored = readStored()
  const content = stored === null ? original : await codec.fromMarkdown(stored)
  if (!root.value) return
  const current = new Editor({
    extensions: [
      ...codec.extensions(),
      Placeholder.configure({ placeholder: "Human only: write or paste here…" }),
      DraftKeys,
    ],
    content,
    autofocus: "end",
    editorProps: { attributes: { "aria-label": "Your text" } },
  })
  current.on("update", () => {
    clearTimeout(storing)
    storing = setTimeout(() => void store(current), 300)
  })
  current.on("blur", () => {
    setTimeout(() => {
      if (!current.isDestroyed && away(document.activeElement)) void commit()
    })
  })
  editor.value = current
})

onBeforeUnmount(() => {
  clearTimeout(storing)
  editor.value?.destroy()
})

watch(
  () => props.saving,
  (saving) => editor.value?.setEditable(!saving),
)

useResizeObserver(root, ([entry]) => {
  const size = Math.ceil(entry?.borderBoxSize?.[0]?.blockSize ?? root.value?.offsetHeight ?? 0)
  if (size === height.value) return
  height.value = size
  emit("size", size)
})

const style = computed(() => {
  const { left, top, width, scale } = props.place
  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    transform: scale === 1 ? undefined : `scale(${scale})`,
  }
})

const clipStyle = computed(() => {
  const { top, scale, clip } = props.place
  const visibleTop = Math.max(0, (clip.top - top) / scale)
  const visibleBottom = Math.max(0, height.value - (clip.bottom - top) / scale)
  return { clipPath: `inset(${visibleTop}px 0 ${visibleBottom}px 0)` }
})

defineExpose({ commit })
</script>

<template>
  <div
    ref="root"
    class="typeset comark-typeset pointer-events-none fixed z-20 origin-top-left"
    :style="style"
    data-draft-notes-editor
  >
    <div
      class="drop-draft-notes pointer-events-auto"
      :style="clipStyle"
      :data-saving="saving ? '' : undefined"
      :aria-busy="saving"
    >
      <ViewerEditorContent v-if="editor && root" :editor="editor" :accept="refuseFiles" :toolbar-host="root" />
    </div>
  </div>
</template>

<style scoped>
[data-draft-notes-editor] {
  --comark-font: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --comark-grain: none;
  --typeset-size: 15px;
}

.drop-draft-notes[data-saving] {
  opacity: 0.6;
}

.drop-draft-notes :deep(.ProseMirror) {
  outline: none;
}

.drop-draft-notes :deep(.ProseMirror > *) {
  margin-block: 0.5em;
}

.drop-draft-notes :deep(.ProseMirror > :first-child) {
  margin-top: 0;
}

.drop-draft-notes :deep(.ProseMirror > :last-child) {
  margin-bottom: 0;
}

.drop-draft-notes :deep(.ProseMirror p.is-editor-empty:first-child::before) {
  content: attr(data-placeholder);
  float: left;
  height: 0;
  color: var(--muted-foreground);
  opacity: 0.7;
  pointer-events: none;
}
</style>
