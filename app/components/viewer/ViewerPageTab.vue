<script setup lang="ts">
import type { DropComment } from "#shared/types"

const props = defineProps<{
  comments: DropComment[]
  commenting: boolean
  canComment: boolean
  visible: boolean
  questions?: boolean
  draftKey?: string
}>()
const emit = defineEmits<{ open: [comment: DropComment]; expand: []; draftChange: [id: string, pending: boolean] }>()

const hint = "Comment on the whole page"
const expanded = ref(false)
const root = useTemplateRef<HTMLElement>("root")
const trigger = useTemplateRef<HTMLButtonElement>("trigger")
const composer = useTemplateRef<{ focus: () => void }>("composer")
const count = computed(() => props.comments.length)
const waiting = computed(() => props.comments.filter(waitsOnReader).length)
const state = computed(() => {
  if (!props.visible) return "none"
  if (expanded.value && (count.value || props.canComment)) return "open"
  if ((props.commenting || props.questions) && props.canComment) return "hint"
  return count.value ? "count" : "none"
})
const composing = computed(() => state.value === "open" && props.canComment)
const labelled = computed(() => state.value === "hint" || (state.value === "open" && props.canComment))
const name = computed(() => {
  if (!labelled.value)
    return `${count.value} ${count.value === 1 ? "comment" : "comments"} on the whole page, ${waiting.value || "none"} waiting on you`
  return count.value ? `${hint}, ${count.value} open` : hint
})
const faces = computed(() => {
  const seen = new Map<string, { name: string; image: string | null }>()
  for (const comment of props.comments)
    if (!seen.has(comment.authorId))
      seen.set(comment.authorId, { name: comment.authorName, image: comment.authorImage })
  return [...seen.values()].slice(0, 3)
})

async function show() {
  if (!props.visible) return
  expanded.value = true
  await nextTick()
  composer.value?.focus()
}
function close(refocus: "auto" | "always" | "never" = "auto") {
  if (!expanded.value) return
  const inside = root.value?.contains(document.activeElement)
  expanded.value = false
  if (refocus === "always" || (refocus === "auto" && inside))
    void nextTick(() => trigger.value?.focus({ preventScroll: true }))
}
function press() {
  if (state.value === "open") return close()
  if (state.value === "hint") return void show()
  expanded.value = true
}
function escape(event: KeyboardEvent) {
  if (state.value !== "open") return
  event.stopPropagation()
  event.preventDefault()
  close("always")
}
function open(comment: DropComment) {
  expanded.value = false
  emit("open", comment)
}
onClickOutside(root, () => close())
useEventListener("blur", () => document.activeElement instanceof HTMLIFrameElement && close())
watch(state, (now) => now === "none" && (expanded.value = false))
watch(expanded, (now) => now && emit("expand"))

defineExpose({ show, close, composing })
</script>

<template>
  <div
    v-show="state !== 'none'"
    ref="root"
    class="pointer-events-none flex min-w-0 justify-center"
    :class="state === 'open' && 'order-last basis-full'"
    data-page-tab
    :data-state="state"
  >
    <section
      aria-label="Comments on the whole page"
      class="pointer-events-auto flex min-w-0 flex-col overflow-hidden bg-default"
      :class="state === 'open' ? 'page-card' : 'page-tab'"
      :inert="state === 'none'"
      @keydown.esc="escape"
    >
      <button
        ref="trigger"
        :aria-expanded="state === 'open'"
        :aria-label="name"
        class="flex w-full min-w-0 shrink-0 items-center text-left whitespace-nowrap tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
        :class="
          state === 'open'
            ? 'h-[34px] gap-2 pr-2 pl-3 text-[13px] text-muted hover:bg-elevated'
            : 'h-7 gap-1.5 px-2.5 text-xs text-muted hover:text-toned'
        "
        data-page-tab-trigger
        :data-waiting="waiting || undefined"
        type="button"
        @click="press"
      >
        <span v-if="count" aria-hidden="true" class="flex shrink-0 -space-x-1">
          <UAvatar
            v-for="face in faces"
            :key="face.name"
            :alt="face.name"
            class="ring-1 ring-(--ui-bg)"
            :class="state === 'open' ? 'size-[18px] text-[8px]' : 'size-4 text-[7px]'"
            :src="face.image ?? undefined"
          />
        </span>
        <UIcon v-else aria-hidden="true" class="size-3.5 shrink-0" :name="COMMENT_ICON" />
        <span class="min-w-0 truncate">
          <span class="font-medium" :class="state === 'open' && 'text-highlighted'">{{
            state === "hint" && !count && !questions ? hint : "Page"
          }}</span>
          <span v-if="waiting" class="text-highlighted"> · {{ waiting }}</span>
        </span>
        <UIcon
          aria-hidden="true"
          class="ml-auto shrink-0"
          :class="state === 'open' ? 'size-4' : 'size-3.5 rotate-180'"
          name="i-mingcute-down-line"
        />
      </button>
      <div v-show="state === 'open'" class="flex min-h-0 flex-col">
        <ul
          v-if="count"
          aria-label="Comments on the whole page"
          class="min-h-0 overflow-y-auto overscroll-contain border-t border-default"
        >
          <li v-for="comment in comments" :key="comment.id">
            <button
              class="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-inverted"
              :data-comment="comment.id"
              type="button"
              @click="open(comment)"
            >
              <UAvatar
                :alt="comment.authorName"
                class="mt-0.5 size-5 shrink-0 text-[9px]"
                :src="comment.authorImage ?? undefined"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-xs font-medium text-highlighted">{{ comment.authorName }}</span>
                <span class="line-clamp-2 text-sm text-toned">{{ comment.body }}</span>
              </span>
              <span v-if="comment.replies.length" class="shrink-0 pt-0.5 text-xs text-dimmed tabular-nums">
                {{ comment.replies.length }} {{ comment.replies.length === 1 ? "reply" : "replies" }}
              </span>
            </button>
          </li>
        </ul>
        <div v-show="canComment" class="shrink-0 border-t border-default">
          <KeepAlive>
            <ViewerPageComposer
              :key="draftKey"
              ref="composer"
              @draft-change="(id, pending) => emit('draftChange', id, pending)"
            />
          </KeepAlive>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.page-tab {
  position: relative;
  z-index: 1;
  margin-bottom: calc(-1 * var(--tab-overlap, 0px));
  padding-bottom: var(--tab-tuck, 0px);
  border: 1px solid var(--ui-border);
  border-radius: 8px;
}

.page-card {
  width: 100%;
  max-width: 28rem;
  max-height: min(28rem, 60dvh);
  border-radius: 12px;
  box-shadow:
    0 4px 6px -1px rgb(0 0 0 / 0.1),
    0 2px 4px -2px rgb(0 0 0 / 0.1),
    0 0 0 1px var(--ui-border);
  transform-origin: bottom;
  animation: rise 200ms var(--ease-out);
}

@keyframes rise {
  from {
    opacity: 0;
    translate: 0 0.5rem;
    scale: 0.98;
  }
}

@media (prefers-reduced-motion: reduce) {
  .page-card {
    animation: none;
  }
}
</style>
