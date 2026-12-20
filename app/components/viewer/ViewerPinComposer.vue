<script setup lang="ts">
import { CommentCardComposer, type CommentComposerSubmit } from "@vite-hub/ui-composer"
import { COMMENT_IMAGE_TYPES } from "#shared/schemas"

const emit = defineEmits<{ submit: [body: string, files: File[], mentions: string[]]; cancel: [] }>()
const sendAfterPaste = usePasteSend()
const draft = injectReviewDraft()!
const { user, users } = injectDropComments()!
const { body, mentions } = draft
const files = draft.images.files
const lookup = async (query: string) => draft.rememberPeople(await users(query))
const composer = useTemplateRef<{ fail: (reason?: string, text?: string) => void }>("composer")
function send(sent: CommentComposerSubmit) {
  emit("submit", sent.body, sent.files, sent.mentions)
}
function focusPadding(event: MouseEvent) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return
  if (event.target.closest("textarea, button, input, a")) return
  event.preventDefault()
  event.target.closest("[data-pin-composer]")?.querySelector("textarea")?.focus({ preventScroll: true })
}
function pasted(event: ClipboardEvent) {
  sendAfterPaste(event, { write: (text) => (body.value = text) }, () =>
    emit("submit", body.value, files.value, mentions.value),
  )
}
defineExpose({
  fail: async (reason?: string, text?: string) => {
    composer.value?.fail(reason, text)
  },
})
</script>

<template>
  <div data-pin-composer @mousedown.left="focusPadding" @paste.capture="pasted">
    <CommentCardComposer
      ref="composer"
      v-model="body"
      v-model:files="files"
      v-model:mentions="mentions"
      :accept="COMMENT_IMAGE_TYPES.join(',')"
      edit-images
      :busy="draft.images.blockEditorSubmit?.value"
      :error="draft.images.problem.value"
      :user="user"
      :users="lookup"
      :people="draft.people.value"
      @cancel="emit('cancel')"
      @submit="send"
    >
      <template v-if="!user" #mention-empty>Sign in to mention someone.</template>
    </CommentCardComposer>
  </div>
</template>
