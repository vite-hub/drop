<script setup lang="ts">
import { writtenBy } from "#shared/agents"
import { CommentTrigger } from "vite-hub/ui"
import type { DropComment } from "#shared/types"

const props = defineProps<{
  comments: DropComment[]
  canComment: boolean
  visible: boolean
  mode?: boolean
  draftKey?: string
}>()
const emit = defineEmits<{ open: [comment: DropComment]; expand: []; draftChange: [id: string, pending: boolean] }>()

const hint = "Comment on the whole page"
const expanded = ref(false)
const root = useTemplateRef<HTMLElement>("root")
const trigger = useTemplateRef<InstanceType<typeof CommentTrigger>>("trigger")
const composer = useTemplateRef<{ focus: () => void }>("composer")
const count = computed(() => props.comments.length)
const waiting = computed(() => props.comments.filter(waitsOnReader).length)
const state = computed(() => {
  if (!props.visible) return "none"
  if (props.mode && props.canComment) return "open"
  if (expanded.value && (count.value || props.canComment)) return "open"
  if (props.canComment) return "hint"
  return count.value ? "count" : "none"
})
const composing = computed(() => state.value === "open" && props.canComment)
const composerLoaded = ref(composing.value)
let pendingFocus = false
watch(composing, (on) => {
  if (on) composerLoaded.value = true
  else pendingFocus = false
})
watch(composer, (instance) => {
  if (instance && pendingFocus) {
    pendingFocus = false
    instance.focus()
  }
})
const labelled = computed(() => state.value === "hint" || (state.value === "open" && props.canComment))
const name = computed(() => {
  if (!labelled.value)
    return `${count.value} ${count.value === 1 ? "comment" : "comments"} on the whole page, ${waiting.value || "none"} waiting on you`
  if (!count.value) return hint
  return `${hint}, ${count.value} open${waiting.value ? `, ${waiting.value} waiting on you` : ""}`
})

function focus() {
  if (composer.value) {
    pendingFocus = false
    composer.value.focus()
  } else if (composing.value) {
    pendingFocus = true
  }
}
async function show() {
  if (!props.visible) return
  expanded.value = true
  await nextTick()
  focus()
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
  if (props.mode || state.value !== "open") return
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

watch(
  () => props.mode && composing.value,
  (active) => {
    if (!active) return
    expanded.value = false
    void nextTick(focus)
  },
)

const atTop = usePageCardAtTop()
const top = computed(() => state.value === "open" && atTop.value)
const card = useTemplateRef<HTMLElement>("card")
const dock = computed(() => root.value?.closest<HTMLElement>(".review-dock") ?? null)
const topOffset = ref(0)
function measureTop() {
  if (dock.value) topOffset.value = 16 - dock.value.offsetTop
}
const container = () => (dock.value?.offsetParent instanceof HTMLElement ? dock.value.offsetParent : null)
useResizeObserver(() => (top.value ? [dock.value, container()] : []), measureTop)
watch(top, (on) => on && nextTick(measureTop), { immediate: true })

const motion = usePreferredReducedMotion()
const drag = ref<{ pointer: number; from: number; by: number; moved: boolean } | null>(null)
function grab(event: PointerEvent) {
  if (state.value !== "open" || event.button !== 0 || !event.isPrimary || !(event.target instanceof Element)) return
  if (event.target.closest("button, a, input, select, label, [contenteditable], [role=button], [role=listbox]")) return
  const field = event.target.closest("textarea")
  if (field?.value) return
  drag.value = { pointer: event.pointerId, from: event.clientY, by: 0, moved: false }
}
useEventListener("pointermove", (event: PointerEvent) => {
  const held = drag.value
  if (!held || event.pointerId !== held.pointer) return
  if (!held.moved && !(event.buttons & 1)) return void (drag.value = null)
  held.by = event.clientY - held.from
  if (!held.moved && Math.abs(held.by) < 6) return
  if (!held.moved) {
    held.moved = true
    card.value?.setPointerCapture(held.pointer)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    getSelection()?.removeAllRanges()
  }
  event.preventDefault()
})
useEventListener(["pointerup", "pointercancel"], async (event: PointerEvent) => {
  const held = drag.value
  if (!held || event.pointerId !== held.pointer) return
  const box = card.value
  const before = box?.getBoundingClientRect().top ?? 0
  drag.value = null
  if (!held.moved || !box || event.type === "pointercancel") return
  const frame = (container() ?? document.documentElement).getBoundingClientRect()
  atTop.value = event.clientY < frame.top + frame.height / 2
  await nextTick()
  measureTop()
  await nextTick()
  const shift = before - box.getBoundingClientRect().top
  if (shift && motion.value !== "reduce")
    box.animate([{ translate: `0 ${shift}px` }, { translate: "0 0" }], {
      duration: 200,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    })
})

defineExpose({ focus, close, composing })
</script>

<template>
  <div
    v-show="state !== 'none'"
    ref="root"
    class="pointer-events-none flex min-w-0 justify-center"
    :class="state === 'open' && 'order-first basis-full'"
    :style="top ? { top: `${topOffset}px` } : undefined"
    data-page-tab
    :data-state="state"
    :data-top="top || undefined"
  >
    <section
      ref="card"
      aria-label="Comments on the whole page"
      class="pointer-events-auto flex min-w-0 flex-col overflow-hidden bg-default"
      :class="
        state === 'open'
          ? ['page-card', mode ? 'rounded-[18px] surface-comment' : 'rounded-xl shadow-md ring ring-default']
          : 'page-tab'
      "
      :inert="state === 'none'"
      :style="drag?.moved ? { translate: `0 ${drag.by}px`, transition: 'none', cursor: 'grabbing' } : undefined"
      :data-dragging="drag?.moved || undefined"
      @keydown.esc="escape"
      @pointerdown="grab"
    >
      <CommentTrigger
        v-if="!mode"
        ref="trigger"
        :active="state === 'open'"
        :count="count"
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
        @click="press"
      >
        <span class="min-w-0 truncate font-medium" :class="state === 'open' && 'text-highlighted'">Page</span>
        <Icon
          aria-hidden="true"
          class="order-last ml-auto shrink-0"
          :class="state === 'open' ? 'size-4' : 'size-3.5 rotate-180'"
          name="i-mingcute-down-line"
        />
      </CommentTrigger>
      <div v-show="state === 'open'" class="flex min-h-0 flex-col overflow-y-auto overscroll-contain">
        <ul
          v-if="count && !mode"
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
              <UiAvatar
                :alt="writtenBy(comment)"
                class="mt-0.5 size-5 shrink-0 text-[9px]"
                :src="(comment.agent ? comment.agent.image : comment.authorImage) ?? undefined"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-xs font-medium text-highlighted">{{ writtenBy(comment) }}</span>
                <span class="line-clamp-2 text-sm text-toned">{{ comment.body }}</span>
              </span>
              <span v-if="comment.replies.length" class="shrink-0 pt-0.5 text-xs text-dimmed tabular-nums">
                {{ comment.replies.length }} {{ comment.replies.length === 1 ? "reply" : "replies" }}
              </span>
            </button>
          </li>
        </ul>
        <div v-show="canComment" class="shrink-0" :class="!mode && 'border-t border-default'">
          <slot />
          <KeepAlive>
            <LazyViewerPageComposer
              v-if="composerLoaded"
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
[data-waiting] :deep([data-slot="comment-count"]) {
  color: var(--ui-text-highlighted);
  font-weight: 500;
}

.page-tab {
  position: relative;
  z-index: 1;
  margin-bottom: calc(-1 * var(--tab-overlap, 0px));
  padding-bottom: var(--tab-tuck, 0px);
  border: 1px solid var(--ui-border);
  border-radius: 8px;
}

/* At the top it leaves the dock's flow, so the pill doesn't keep an empty row where the card was. */
[data-top] {
  position: absolute;
  inset-inline: 0;
}

[data-dragging] {
  user-select: none;
}

.page-card {
  --comment-focus-edge: light-dark(rgb(0 0 0 / 12%), rgb(255 255 255 / 16%));
  position: relative;
  z-index: 2;
  width: 100%;
  max-width: 28rem;
  max-height: min(28rem, 60dvh, var(--review-card-height, 100dvh));
  transform-origin: bottom;
  animation: rise 200ms var(--ease-out);
}

/* While typing on a phone the card is all that's left above the keyboard, so it takes that room. */
.review-dock[data-keyboard] .page-card {
  max-height: min(28rem, var(--review-card-height, 100dvh));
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
