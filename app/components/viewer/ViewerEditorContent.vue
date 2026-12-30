<script setup lang="ts">
import type { Editor } from "@tiptap/vue-3"
import { EditorView, useMarkdownEditor, type MarkdownEditorUpload } from "@vite-hub/ui/editor"
import { createEditorHandlers, runItem } from "@vite-hub/ui/editor/core"
import { EDITOR_TOOLS, SELECTION_BAR, type EditorTool } from "~/utils/editor-tools"
import { CommentSelectionBar } from "vite-hub/ui"
import * as v from "valibot"

const props = defineProps<{
  editor: Editor
  upload?: MarkdownEditorUpload
  accept: (file: File) => boolean
  toolbarHost?: HTMLElement
  typeset?: boolean
  canComment?: boolean
}>()
const emit = defineEmits<{ comment: [] }>()
const prompt = usePrompt()
const notify = useNotify()
const { menuItems } = useMarkdownEditor(ref(""), {
  editor: props.editor,
  upload: toRef(props, "upload"),
  accept: toRef(props, "accept"),
  onError: ({ error, file }) => notify.fail(`Couldn't upload ${file.name}`, error),
})
const handlers = createEditorHandlers()
function run(tool: EditorTool, event: Event) {
  if (tool.kind === "link") void editLink()
  else runItem(handlers, props.editor, tool, event)
}
defineExpose({ run })
const toolbar = computed(() => ({
  items: [...(props.canComment ? [[{ slot: "comment" }]] : []), ...EDITOR_TOOLS],
  pluginKey: SELECTION_BAR,
  appendTo: props.toolbarHost,
  "data-slot": "comment-selection-bar",
  class: "selection-tools pointer-events-auto",
}))
async function editLink() {
  const editor = props.editor
  const previous: string | undefined = editor.getAttributes("link").href
  const href = await prompt({
    title: previous ? "Edit link" : "Insert link",
    label: "URL",
    initial: previous ?? "",
    confirmLabel: previous ? "Save" : "Insert",
    schema: previous ? v.pipe(v.string(), v.trim()) : undefined,
  })
  if (href === null || editor.isDestroyed || !editor.isEditable) return
  const chain = editor.chain().focus().extendMarkRange("link")
  void (href.trim() ? chain.setLink({ href: href.trim() }) : chain.unsetLink()).run()
}
</script>
<template>
  <div class="vh-markdown-editor" data-slot="markdown-editor">
    <EditorView :editor="editor" :typeset :toolbar="toolbar" :menu="{ items: menuItems }">
      <template #comment>
        <CommentSelectionBar @comment="emit('comment')" />
      </template>
      <template #item="{ item, isActive, isDisabled }">
        <ViewerToolButton
          :tool="item"
          :pressed="item.kind === 'link' ? editor.isActive('link') : isActive(item)"
          :disabled="item.kind === 'link' ? !editor.isEditable : isDisabled(item)"
          @run="run(item, $event)"
        />
      </template>
    </EditorView>
  </div>
</template>
