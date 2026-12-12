<script setup lang="ts">
import { CommentComposer, type CommentComposerSubmit } from "vite-hub/ui"
import { COMMENT_IMAGE_TYPES } from "#shared/schemas"

const emit = defineEmits<{ submit: [body: string, files: File[], mentions: string[]]; cancel: [] }>()
const sendAfterPaste = usePasteSend()
const draft = injectReviewDraft()!
const { user, users } = injectDropComments()!
const { body, mentions } = draft
const files = draft.images.files
const composer = useTemplateRef<{ focus: () => void }>("composer")
const lookup = async (query: string) => draft.rememberPeople(await users(query))
const error = ref<string>()
watch(draft.body, () => (error.value = undefined))
function send(sent: CommentComposerSubmit) {
  emit("submit", sent.body, sent.files, sent.mentions)
}
function focusPadding(event: MouseEvent) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return
  if (event.target.closest("textarea, button, input, a")) return
  event.preventDefault()
  composer.value?.focus()
}
function pasted(event: ClipboardEvent) {
  sendAfterPaste(event, { write: (text) => (body.value = text) }, () =>
    emit("submit", body.value, files.value, mentions.value),
  )
}
defineExpose({
  fail: async (reason?: string, text?: string) => {
    if (text && !draft.body.value) draft.body.value = text
    error.value = reason ?? "Couldn't send. Try again."
  },
})
</script>

<template>
  <div data-comment-editor data-pin-composer @mousedown.left="focusPadding" @paste.capture="pasted">
    <CommentComposer
      ref="composer"
      v-model="body"
      v-model:files="files"
      v-model:mentions="mentions"
      :accept="COMMENT_IMAGE_TYPES.join(',')"
      allow-empty
      :autofocus="false"
      :error="error || draft.images.problem.value"
      frame="none"
      :guard="false"
      layout="row"
      placeholder="Comment, ↵ to send"
      size="sm"
      :user="user"
      :users="lookup"
      :people="draft.people.value"
      @cancel="emit('cancel')"
      @submit="send"
    />
  </div>
</template>

<style>
/* Keep lookup results in the measured card so both floating cards grow to show them. The cards don't clip: the text
   field scrolls itself, and the attached pictures fan out above the card with their Remove buttons. */
[data-pin-composer] [data-slot="comment-composer-mentions"] {
  position: static;
  margin-top: 0.25rem;
}
</style>
