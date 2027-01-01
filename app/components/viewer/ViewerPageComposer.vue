<script setup lang="ts">
import { CommentComposer, type CommentComposerSubmit } from "vite-hub/ui"
import { COMMENT_IMAGE_TYPES } from "#shared/schemas"
import type { Sent } from "~/composables/useDrop"

const {
  label = "Comment on this item",
  placeholder,
  deliver,
  draft,
  pin,
} = defineProps<{
  label?: string
  placeholder?: string
  deliver?: (body: string, files: File[], mentions: string[]) => Promise<Sent<unknown>>
  draft?: Pick<NonNullable<ReturnType<typeof injectReviewDraft>>, "images" | "mentions" | "scope">
  pin?: (body: string, files: File[], mentions: string[]) => void
}>()
const body = defineModel<string>({ default: "" })
const emit = defineEmits<{ draftChange: [id: string, pending: boolean] }>()
const draftId = useId()
const { addPageComment, people, user, users } = injectDropComments()!
const fields = injectSiteCommentFields()
const missing = computed(() => (deliver ? [] : (fields?.missing.value ?? [])))
const images = draft?.images ?? useImagePicks()
const files = images.files
const mentions = draft?.mentions ?? ref<string[]>([])
const error = ref<string>()
const root = useTemplateRef<HTMLElement>("root")
const empty = computed(() => !body.value.trim() && !files.value.length)
const sending = ref(0)
watch(
  () => !empty.value || sending.value > 0,
  (pending) => emit("draftChange", draftId, pending),
  { flush: "sync", immediate: true },
)
onBeforeUnmount(() => emit("draftChange", draftId, false))
watch(missing, () => (error.value = undefined))

async function send(sent: CommentComposerSubmit) {
  if (missing.value.length) {
    error.value = `Fill in ${missing.value.join(", ")}.`
    return
  }
  error.value = undefined
  if (pin) return pin(sent.body, sent.files, sent.mentions)
  const scope = draft?.scope.value
  sending.value++
  body.value = ""
  mentions.value = []
  images.clear()
  try {
    const saved = await (deliver ?? addPageComment)(sent.body, sent.files, sent.mentions)
    if ("value" in saved || draft?.scope.value !== scope) return
    body.value = [sent.body, body.value].filter(Boolean).join("\n")
    mentions.value = [...new Set([...sent.mentions, ...mentions.value])]
    images.add(sent.files)
    error.value = saved.error ?? "Couldn't send. Try again."
  } finally {
    sending.value--
  }
}
defineExpose({
  focus: () => root.value?.querySelector("textarea")?.focus({ preventScroll: true }),
  fail: (reason = "Couldn't send. Try again.") => (error.value = reason),
})
</script>

<template>
  <section ref="root" :aria-label="label" class="flex flex-col" data-page-composer>
    <LazyViewerCommentFields v-if="!deliver && fields?.schema.value && !empty" class="px-3 pt-1.5" />
    <CommentComposer
      v-model="body"
      v-model:files="files"
      v-model:mentions="mentions"
      :accept="COMMENT_IMAGE_TYPES.join(',')"
      allow-empty
      attach-label="Image, or paste one"
      edit-images
      :busy="images.blockEditorSubmit?.value"
      :autofocus="false"
      bubble-escape
      :error="images.problem.value || error"
      frame="none"
      :guard="false"
      :label="label"
      layout="row"
      :people="people"
      :placeholder="placeholder"
      submit-label="Send comment"
      :user="user"
      :users="users"
      @submit="send"
      @update:model-value="error = undefined"
    >
      <template v-if="!user" #mention-empty>Sign in to mention someone.</template>
    </CommentComposer>
  </section>
</template>
