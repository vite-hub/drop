<script setup lang="ts">
const emit = defineEmits<{ draftChange: [id: string, pending: boolean] }>()
const sendAfterPaste = usePasteSend()
const draftId = useId()
const { addPageComment } = injectDropComments()!
const fields = injectSiteCommentFields()
const missing = computed(() => fields?.missing.value ?? [])
const images = useImagePicks()
const body = ref("")
const error = ref<string>()
const field = useTemplateRef<HTMLTextAreaElement>("field")
useTextareaAutosize({ element: field, input: body })
const touch = useMediaQuery("(hover: none) and (pointer: coarse)")
const empty = computed(() => !body.value.trim() && !images.picks.value.length)
const sending = ref(0)
watch(
  () => !empty.value || sending.value > 0,
  (pending) => emit("draftChange", draftId, pending),
  { flush: "sync" },
)
onBeforeUnmount(() => emit("draftChange", draftId, false))
watch(missing, () => (error.value = undefined))

async function send() {
  if (empty.value) return
  if (missing.value.length) {
    error.value = `Fill in ${missing.value.join(", ")}.`
    return
  }
  const text = body.value.trim()
  const files = [...images.files.value]
  error.value = undefined
  sending.value++
  body.value = ""
  images.clear()
  try {
    const sent = await addPageComment(text, files)
    if ("value" in sent) return
    body.value = [text, body.value].filter(Boolean).join("\n")
    images.add(files)
    error.value = sent.error ?? "Couldn't send. Try again."
  } finally {
    sending.value--
  }
}
function pasted(event: ClipboardEvent) {
  sendAfterPaste(event, { write: (text) => (body.value = text) }, send)
  images.paste(event)
}
function enter(event: KeyboardEvent) {
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || touch.value) return
  event.preventDefault()
  void send()
}
defineExpose({ focus: () => field.value?.focus({ preventScroll: true }) })
</script>

<template>
  <section
    aria-label="Comment on this item"
    class="flex flex-col"
    data-page-composer
    @dragover.prevent
    @drop="images.drop"
  >
    <ViewerImagePicks class="px-2 pt-2" :picks="images.picks.value" @remove="images.remove" />
    <p v-if="error || images.problem.value" class="px-3 pt-2 text-xs text-error" role="alert">
      {{ error || images.problem.value }}
    </p>
    <LazyViewerCommentFields v-if="fields?.schema.value && !empty" class="px-3 pt-1.5" />
    <div class="flex items-end gap-1 p-[7px]">
      <UiTooltip text="Image, or paste one" :content="{ side: 'top', sideOffset: 8 }">
        <UiButton
          aria-label="Image, or paste one"
          class="size-7 justify-center rounded-full pointer-coarse:size-9"
          icon="i-mingcute-add-line"
          size="sm"
          variant="ghost"
          @click="images.open"
        />
      </UiTooltip>
      <textarea
        ref="field"
        v-model="body"
        aria-label="Comment on this item"
        class="max-h-[200px] min-h-7 min-w-0 flex-1 resize-none self-center bg-transparent px-1 py-1 text-base/5 text-highlighted outline-none placeholder:text-dimmed sm:text-sm/5"
        enterkeyhint="send"
        placeholder="Add a comment"
        rows="1"
        @input="error = undefined"
        @keydown.enter="enter"
        @paste="pasted"
      />
      <UiButton
        aria-label="Send comment"
        class="size-7 justify-center rounded-full disabled:bg-elevated disabled:text-muted pointer-coarse:size-9"
        :disabled="empty || missing.length > 0"
        icon="i-mingcute-arrow-up-line"
        size="sm"
        :ui="{ leadingIcon: 'pointer-coarse:size-5' }"
        @click="send"
      />
    </div>
  </section>
</template>
