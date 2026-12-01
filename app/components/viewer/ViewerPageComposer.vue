<script setup lang="ts">
import type { DropComment } from "#shared/types"

const props = defineProps<{
  earlier: DropComment[]
}>()
const emit = defineEmits<{ draftChange: [id: string, pending: boolean] }>()
const { addPageComment } = injectDropComments()!
const notify = useNotify()
const images = useImagePicks()
const body = ref("")
const error = ref<string>()
const unfolded = ref(false)
const threadId = useId()
const field = useTemplateRef<HTMLTextAreaElement>("field")
useTextareaAutosize({ element: field, input: body })
const touch = useMediaQuery("(hover: none) and (pointer: coarse)")
const empty = computed(() => !body.value.trim() && !images.picks.value.length)
const sending = ref(0)
watch(
  () => !empty.value || sending.value > 0,
  (pending) => emit("draftChange", threadId, pending),
  { flush: "sync" },
)
onBeforeUnmount(() => emit("draftChange", threadId, false))
watch(
  () => props.earlier.length,
  (count) => !count && (unfolded.value = false),
)

async function send() {
  if (empty.value) return
  const text = body.value.trim()
  const files = [...images.files.value]
  const folded = !unfolded.value
  sending.value++
  body.value = ""
  images.clear()
  try {
    const sent = await addPageComment(text, files)
    if ("value" in sent) {
      if (folded) notify.done(sent.value.delivery ? "Comment queued" : "Comment sent")
      return
    }
    body.value = [text, body.value].filter(Boolean).join("\n")
    images.add(files)
    error.value = sent.error ?? "Couldn't send. Try again."
  } finally {
    sending.value--
  }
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
    class="page-composer flex max-h-[min(32rem,70dvh)] flex-col overflow-hidden rounded-[12px] border border-default surface-review"
    data-page-composer
    @dragover.prevent
    @drop="images.drop"
  >
    <ul
      v-if="unfolded && earlier.length"
      :id="threadId"
      aria-label="Earlier comments"
      class="page-thread max-h-60 min-h-0 overflow-y-auto overscroll-contain border-b border-default py-1"
    >
      <ViewerQueueMessages :comments="earlier" />
    </ul>
    <ViewerImagePicks class="px-2 pt-2" :picks="images.picks.value" @remove="images.remove" />
    <p v-if="error || images.problem.value" class="px-3 pt-2 text-xs text-error" role="alert">
      {{ error || images.problem.value }}
    </p>
    <div class="flex items-end gap-1 p-1">
      <UTooltip text="Image, or paste one" :content="{ side: 'top', sideOffset: 8 }">
        <UButton
          aria-label="Image, or paste one"
          color="neutral"
          icon="i-mingcute-pic-line"
          size="sm"
          variant="ghost"
          @click="images.open"
        />
      </UTooltip>
      <textarea
        ref="field"
        v-model="body"
        aria-label="Comment on this item"
        class="max-h-[200px] min-h-7 min-w-0 flex-1 resize-none self-center bg-transparent px-1 py-1 text-base/5 text-highlighted outline-none sm:text-sm/5"
        enterkeyhint="send"
        rows="1"
        @input="error = undefined"
        @keydown.enter="enter"
        @keydown.esc.stop="field?.blur()"
        @paste="images.paste"
      />
      <button
        v-if="earlier.length"
        :aria-controls="unfolded ? threadId : undefined"
        :aria-expanded="unfolded"
        class="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-toned tabular-nums transition-colors hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-inverted"
        type="button"
        @click="unfolded = !unfolded"
      >
        <UIcon :name="unfolded ? 'i-mingcute-down-line' : 'i-mingcute-up-line'" class="size-3.5" />{{ earlier.length }}
        earlier
      </button>
      <UButton
        aria-label="Send comment"
        color="neutral"
        :disabled="empty"
        icon="i-mingcute-arrow-up-line"
        size="sm"
        @click="send"
      />
    </div>
  </section>
</template>

<style scoped>
/* The thread opens at its full height at once: a height that animates makes the box above the pill jump. */
@media (prefers-reduced-motion: no-preference) {
  .page-thread {
    animation: page-thread-in 120ms var(--ease-out);
  }
}

@keyframes page-thread-in {
  from {
    opacity: 0;
  }
}
</style>
