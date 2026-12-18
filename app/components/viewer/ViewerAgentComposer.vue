<script setup lang="ts">
import type { DropComment } from "#shared/types"

const { comments, send } = defineProps<{
  comments: DropComment[]
  send: (data: { body: string; comments: number[]; requestId: string }, files: File[]) => Promise<void>
}>()
const images = useImagePicks()
const body = ref("")
const ticked = ref<string[]>([])
const attached = ref<string[]>([])
const error = ref<string>()
const sending = ref(false)
const field = useTemplateRef<HTMLTextAreaElement>("field")
useTextareaAutosize({ element: field, input: body })
const touch = useMediaQuery("(hover: none) and (pointer: coarse)")

const rows = computed(() =>
  comments.filter(
    (comment) =>
      needsLook(comment) &&
      !comment.delivery &&
      ((comment.mine && !comment.agent) || attached.value.includes(comment.id)),
  ),
)
const numbers = computed(() => rows.value.filter(({ id }) => ticked.value.includes(id)).map(({ n }) => n))
const suggested = ref("")
const fromPage = computed(() => Boolean(suggested.value) && body.value === suggested.value)
const empty = computed(() => !body.value.trim() && !images.picks.value.length)

let requestId: string | undefined
watch([body, () => numbers.value.join(), images.picks], () => (requestId = undefined), { flush: "sync" })

const tick = (id: string, on: boolean) =>
  (ticked.value = on ? [...new Set([...ticked.value, id])] : ticked.value.filter((item) => item !== id))

async function submit() {
  if (empty.value || sending.value) return
  const sent = { body: body.value.trim(), ticked: ticked.value, attached: attached.value, files: images.files.value }
  const id = (requestId ??= crypto.randomUUID())
  const data = { body: sent.body, comments: numbers.value, requestId: id }
  sending.value = true
  error.value = undefined
  body.value = ""
  ticked.value = attached.value = []
  images.files.value = []
  focus()
  try {
    await send(data, sent.files)
  } catch (cause) {
    const typed = !empty.value || ticked.value.length > 0 || attached.value.length > 0
    body.value = [sent.body, body.value].filter(Boolean).join("\n")
    ticked.value = [...new Set([...sent.ticked, ...ticked.value])]
    attached.value = [...new Set([...sent.attached, ...attached.value])]
    images.files.value = [...sent.files, ...images.files.value]
    if (!typed) requestId = id
    error.value = errorText(cause, "Couldn’t send. Try again.")
  } finally {
    sending.value = false
  }
}
function enter(event: KeyboardEvent) {
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || touch.value) return
  event.preventDefault()
  void submit()
}
const focus = () => field.value?.focus({ preventScroll: true })
function suggest(text: string) {
  if (canSuggest(body.value, suggested.value)) body.value = suggested.value = text
}
function attach(comment: DropComment) {
  attached.value = [...attached.value, comment.id]
  tick(comment.id, true)
}
defineExpose({ focus, attach, suggest })
</script>

<template>
  <section
    aria-label="Message to your agent"
    class="flex shrink-0 flex-col border-t border-default"
    @dragover.prevent
    @drop="images.drop"
  >
    <fieldset v-if="rows.length" class="max-h-28 shrink-0 overflow-y-auto overscroll-contain px-1.5 pt-1.5">
      <legend class="sr-only">Open comments to send along</legend>
      <label
        v-for="comment in rows"
        :key="comment.id"
        class="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-elevated pointer-coarse:py-3.5"
      >
        <UiCheckbox
          :model-value="ticked.includes(comment.id)"
          @update:model-value="tick(comment.id, Boolean($event))"
        />
        <span class="text-muted tabular-nums">#{{ comment.n }}</span>
        <span class="min-w-0 flex-1 truncate">{{ comment.body || comment.quote || "Image" }}</span>
      </label>
    </fieldset>
    <ViewerImagePicks class="px-2 pt-2" :picks="images.picks.value" @remove="images.remove" />
    <p v-if="error || images.problem.value" class="px-3 pt-2 text-xs text-error" role="alert">
      {{ error || images.problem.value }}
    </p>
    <p v-if="fromPage" class="px-3 pt-2 text-xs text-muted">Suggested by this page</p>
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
        aria-label="Message your agent"
        class="max-h-[200px] min-h-7 min-w-0 flex-1 resize-none self-center bg-transparent px-1 py-1 text-base/5 text-highlighted outline-none placeholder:text-dimmed sm:text-sm/5"
        placeholder="Message your agent"
        rows="1"
        @input="error = undefined"
        @keydown.enter="enter"
        @paste="images.paste"
      />
      <UiButton
        aria-label="Send message"
        class="size-7 justify-center rounded-full disabled:bg-elevated disabled:text-muted pointer-coarse:size-9"
        :disabled="empty"
        icon="i-mingcute-arrow-up-line"
        :loading="sending"
        size="sm"
        :ui="{ leadingIcon: 'pointer-coarse:size-5' }"
        @click="submit"
      />
    </div>
  </section>
</template>
