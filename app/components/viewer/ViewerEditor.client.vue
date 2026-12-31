<script setup lang="ts">
import type { EmojiItem } from "@tiptap/extension-emoji"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import type { Editor } from "@tiptap/vue-3"
import { createEditorCodec, uploadKey, uploadPlugin, type UploadOptions } from "comark-ui/editor"
import { splitFrontmatter } from "#shared/frontmatter"
import { LIVE_EDITOR_KIT } from "#shared/live-editor"
import * as v from "valibot"
import type { BufferedCommand } from "~/utils/editor-handoff"
import type { ReadEditPoint } from "~/composables/useViewerFrame"
import type { CommentedText, ViewerPopover } from "~/composables/useViewerAnnotations"
import type { DropComment } from "#shared/types"
import type { EditorTool } from "~/utils/editor-tools"
import { EDITOR_IMAGE_PICK, editorImageExtension } from "#shared/editor-images"
import "comark-ui/typeset.css"
import "#shared/typeset.css"
import "@vite-hub/ui/comment-marks.css"

const props = defineProps<{
  editor?: Editor
  point?: ReadEditPoint
  source?: string
  firstKeys?: HTMLTextAreaElement | null
  commands: BufferedCommand[]
  synced: boolean
  refused: boolean
  dropId: string
  column?: { marginLeft: string; width: string }
  filename: string
  markdown?: string
  headerHeight?: number
  canComment?: boolean
  comments: readonly DropComment[]
  popover: ViewerPopover | null
  marked: boolean
  shownWhileHidden: readonly string[]
  format?: { text: CommentedText; tool: EditorTool }
}>()
const notify = useNotify()
const clicked = props.point?.()
const published =
  (props.point || props.format) && props.source !== undefined
    ? createEditorCodec({ kit: LIVE_EDITOR_KIT })
        .fromMarkdown(splitFrontmatter(props.source).body)
        .catch(() => undefined)
    : undefined

const emit = defineEmits<{
  reveal: []
  focused: [inserted: boolean]
  escape: []
  comment: [text: CommentedText]
  thread: [comment: DropComment | undefined]
  place: [rect: DOMRect, id?: string]
  anchors: [selectors: Map<string, string | null>]
  unplaced: [ids: Set<string>]
  scroll: [by: number]
}>()
const comments = useEditorComments(() => props.editor, {
  comments: () => props.comments,
  open: () => props.popover,
  marked: () => props.marked,
  shownWhileHidden: () => props.shownWhileHidden,
  place: (rect, id) => emit("place", rect, id),
  anchors: (selectors) => emit("anchors", selectors),
  unplaced: (ids) => emit("unplaced", ids),
})
async function matchesSource(markdown: string) {
  const source = await createEditorCodec({ kit: LIVE_EDITOR_KIT }).fromMarkdown(splitFrontmatter(markdown).body)
  const editor = props.editor
  return !!editor && editor.state.doc.eq(editor.schema.nodeFromJSON(source))
}
defineExpose({ matchesSource, mark: comments.mark, reveal: comments.reveal, draftText: comments.draftText })
const content = useTemplateRef<{ run: (tool: EditorTool, event: Event) => void }>("content")
function comment() {
  const text = props.canComment && comments.selected()
  if (!text || !props.editor) return
  props.editor.view.dispatch(props.editor.state.tr.setMeta(SELECTION_BAR, "hide"))
  emit("comment", text)
}
function openThread(event: MouseEvent) {
  if (props.editor?.state.selection.empty) emit("thread", comments.commentAt(event))
}
function insertText(editor: Editor, text: string, from: number, to = from) {
  if (!text) return
  const at = editor.state.selection.from
  editor.view.dispatch(editor.state.tr.insertText(text, at))
  editor.commands.setTextSelection({ from: at + from, to: at + to })
}
function applyCommand(editor: Editor, key: string) {
  const { view, state, commands } = editor
  const { $head } = state.selection
  const erase = key === "Backspace" || key === "Delete"
  const back = key === "Backspace" || key === "ArrowLeft" || key === "ArrowUp" || key === "Home"
  if (key === "Enter" || (erase && (back ? !$head.parentOffset : $head.parentOffset === $head.parent.content.size))) {
    commands.keyboardShortcut(key)
    return
  }
  view.focus()
  const selection = document.getSelection()
  const unit =
    key === "Home" || key === "End" ? "lineboundary" : key === "ArrowUp" || key === "ArrowDown" ? "line" : "character"
  selection?.modify("move", back ? "backward" : "forward", unit)
  if (!selection?.focusNode || !view.dom.contains(selection.focusNode)) return
  const to = view.posAtDOM(selection.focusNode, selection.focusOffset)
  if (erase) commands.deleteRange({ from: Math.min(to, $head.pos), to: Math.max(to, $head.pos) })
  else commands.setTextSelection(to)
}
let focused = false
let restoreFocus = false
watch(
  [() => (props.synced || props.refused) && props.editor, () => props.refused],
  async ([editor]) => {
    if (!editor) {
      restoreFocus = Boolean(props.editor?.isFocused)
      return
    }
    if (focused && !restoreFocus) return
    const [source, point] = await Promise.all([published, clicked])
    await nextTick()
    if (editor !== props.editor || (focused && !restoreFocus)) return
    if (editor.isDestroyed || (!props.synced && !props.refused)) return
    if (props.refused || !editor.isEditable) {
      if (!focused) {
        focused = true
        emit("focused", false)
      }
      return
    }
    if (focused) {
      restoreFocus = false
      if (document.activeElement === document.body) editor.commands.focus()
      return
    }
    comments.mark()
    focused = true
    if (props.format) {
      const { text, tool } = props.format
      emit("reveal")
      await nextTick()
      const rect = source && editor.state.doc.eq(editor.schema.nodeFromJSON(source)) && comments.select(text)
      if (rect) {
        emit("scroll", rect.top - text.rect.top)
        content.value?.run(tool, new Event("click"))
      } else notify.say("Couldn't find that text while editing. Select it again.")
      emit("focused", false)
      return
    }
    const position = clicked
      ? point && editorPosition(editor.state.doc, point, source && editor.schema.nodeFromJSON(source))
      : "end"
    if (typeof position === "number") {
      editor.commands.setTextSelection(position)
      emit("reveal")
      await nextTick()
      if (editor.isDestroyed || !editor.isEditable || editor !== props.editor) {
        emit("focused", false)
        return
      }
      for (const { text, caret, key } of props.commands) {
        insertText(editor, text, caret)
        applyCommand(editor, key)
      }
      const input = props.firstKeys
      if (input) {
        const { value, selectionStart, selectionEnd, selectionDirection } = input
        if (selectionDirection === "backward") insertText(editor, value, selectionEnd, selectionStart)
        else insertText(editor, value, selectionStart, selectionEnd)
      }
      editor.view.focus()
    } else if (position === "end") {
      editor.commands.focus(position)
    } else if (!props.firstKeys?.value && !props.commands.some(({ text }) => text)) {
      notify.say("The draft differs from this version. Click where you want to type.")
    }
    emit("focused", typeof position === "number")
  },
  { immediate: true },
)

const { people: members } = usePeople()
const people = computed(() =>
  members.value.map((member) => {
    const name = member.name ?? member.id
    return { label: name, avatar: { src: member.image, alt: name } }
  }),
)

const emojis = shallowRef<EmojiItem[]>([])
onMounted(async () => {
  emojis.value = (await import("@tiptap/extension-emoji")).gitHubEmojis.filter((emoji) => emoji.emoji)
})

const emojiItems = computed(() =>
  emojis.value.map((item) => ({ label: item.name, emoji: item.emoji, keywords: [...item.tags, ...item.shortcodes] })),
)
const canUpload = (editor: Editor) =>
  props.editor === editor && !editor.isDestroyed && editor.isEditable && props.synced

const imageUpload = (editor: Editor): UploadOptions => ({
  pick: EDITOR_IMAGE_PICK,
  accept: (file) => {
    if (!canUpload(editor)) return false
    if (editorImageExtension(file.type)) return true
    notify.alert(`Couldn't upload ${file.name}`, "Choose a PNG, JPEG, GIF, WebP, or BMP image.")
    return false
  },
  async upload(file, progress) {
    const form = new FormData()
    form.append("file", file)
    form.append("document", props.dropId)
    const { url } = await sendFile("/api/files", form, v.object({ url: v.string() }), { onProgress: progress })
    return url
  },
  onError: (error, file) => notify.fail(`Couldn't upload ${file.name}`, error),
})

watch(
  () => props.editor,
  (editor, _, onCleanup) => {
    if (!editor) return
    const plugin = uploadPlugin(imageUpload(editor))
    const { handlePaste, handleDrop } = plugin.props
    plugin.props.handlePaste = (view, event, slice) =>
      handlePaste?.call(plugin, view, event, slice) || Boolean(event.clipboardData?.files.length)
    plugin.props.handleDrop = (view, event, slice, moved) =>
      handleDrop?.call(plugin, view, event, slice, moved) || (!moved && Boolean(event.dataTransfer?.files.length))
    editor.registerPlugin(plugin)
    const escape = new PluginKey("review")
    editor.registerPlugin(
      new Plugin({
        key: escape,
        props: {
          handleKeyDown(_view, event) {
            if (event.code === "KeyM" && event.shiftKey && (event.metaKey || event.ctrlKey)) {
              comment()
              return true
            }
            if (event.key !== "Escape" || event.isComposing) return false
            emit("escape")
            return true
          },
        },
      }),
    )
    onCleanup(() => {
      if (editor.isDestroyed) return
      editor.unregisterPlugin(uploadKey)
      editor.unregisterPlugin(escape)
    })
  },
  { immediate: true },
)

const options = computed(() => props.editor && imageUpload(props.editor))
</script>

<template>
  <div class="drop-doc grow shrink-0">
    <main class="relative pb-24" :style="column">
      <ViewerEditorDocument :filename="filename" :source="markdown" :header-height="headerHeight">
        <template #actions><slot name="actions" /></template>
        <ViewerEditorContent
          v-if="editor && options"
          :upload="canUpload(editor) ? options.upload : undefined"
          :accept="options.accept!"
          :key="editor.instanceId"
          ref="content"
          class="typeset comark-typeset"
          :editor="editor"
          :can-comment="canComment"
          @comment="comment"
          @click="openThread"
        />
      </ViewerEditorDocument>
      <ViewerCodeLanguages v-if="editor && synced" :editor="editor" />
    </main>
    <template v-if="editor">
      <ViewerMentionMenu :key="'emoji' + editor.instanceId" char=":" :editor="editor" :items="emojiItems" :limit="24" />
      <ViewerMentionMenu :key="'people' + editor.instanceId" char="@" :limit="8" :editor="editor" :items="people" />
    </template>
  </div>
</template>
