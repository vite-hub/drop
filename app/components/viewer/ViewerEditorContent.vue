<script setup lang="ts">
import { EditorContent, type Editor } from "@tiptap/vue-3"
import {
  EditorDragHandle,
  EditorToolbar,
  EditorSuggestionMenu,
  typesetCss,
  useMarkdownEditor,
  type MarkdownEditorUpload,
} from "@vite-hub/ui/editor"
import { Toggle } from "@ui-sdk/vue/toggle"
import * as v from "valibot"

const props = defineProps<{
  editor: Editor
  upload?: MarkdownEditorUpload
  accept: (file: File) => boolean
  toolbarHost?: HTMLElement
}>()
const prompt = usePrompt()
const notify = useNotify()
const { toolbarItems, menuItems } = useMarkdownEditor(ref(""), {
  editor: props.editor,
  upload: toRef(props, "upload"),
  accept: toRef(props, "accept"),
  onError: ({ error, file }) => notify.fail(`Couldn't upload ${file.name}`, error),
})
const tools = [...toolbarItems, [{ slot: "link" }]]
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
    <div class="vh-markdown-editor-content vh-typeset" data-slot="markdown-editor-content">
      <component :is="'style'" data-comark-typeset :innerHTML="typesetCss" />
      <EditorContent :editor="editor" />
    </div>
    <EditorToolbar :editor="editor" :items="tools" layout="bubble" :append-to="toolbarHost" class="pointer-events-auto">
      <template #link>
        <Toggle
          aria-label="Link"
          data-size="sm"
          :pressed="editor.isActive('link')"
          :disabled="!editor.isEditable"
          @pressed-change="editLink"
        >
          <Icon name="i-mingcute-link-line" class="size-4" />
        </Toggle>
      </template>
    </EditorToolbar>
    <EditorSuggestionMenu :editor="editor" :items="menuItems" />
    <EditorDragHandle :editor="editor" />
  </div>
</template>
