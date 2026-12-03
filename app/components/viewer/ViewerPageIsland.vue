<script setup lang="ts">
import type { DropComment } from "#shared/types"

const props = defineProps<{
  comments: DropComment[]
  commenting: boolean
  canComment: boolean
  visible: boolean
  draftKey?: string
}>()
const emit = defineEmits<{ open: [comment: DropComment]; draftChange: [id: string, pending: boolean] }>()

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
  if (props.commenting && props.canComment) return "hint"
  return count.value ? "count" : "none"
})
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
function close(refocus = false) {
  if (!expanded.value) return
  const inside = root.value?.contains(document.activeElement)
  expanded.value = false
  if (refocus || inside) void nextTick(() => trigger.value?.focus({ preventScroll: true }))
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
  close(true)
}
function open(comment: DropComment) {
  expanded.value = false
  emit("open", comment)
}
onClickOutside(root, () => close())
useEventListener("blur", () => document.activeElement instanceof HTMLIFrameElement && close())
watch(state, (now) => now === "none" && (expanded.value = false))

defineExpose({ show, close })
</script>

<template>
  <div
    ref="root"
    class="pointer-events-none absolute inset-x-0 top-3 z-30 grid justify-items-center"
    data-page-island
    :data-state="state"
  >
    <Transition
      enter-active-class="motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:ease-(--ease-out)"
      enter-from-class="-translate-y-2 opacity-0"
      leave-active-class="motion-safe:transition-[opacity,translate] motion-safe:duration-150 motion-safe:ease-(--ease-out)"
      leave-to-class="-translate-y-2 opacity-0"
    >
      <section
        v-show="state !== 'none'"
        aria-label="Comments on the whole page"
        class="pointer-events-auto flex max-h-[min(28rem,60dvh)] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-2xl border border-default surface-review"
        :class="state === 'open' && 'w-[min(21.25rem,100%-1.5rem)]'"
        :inert="state === 'none'"
        @keydown.esc="escape"
      >
        <button
          ref="trigger"
          :aria-expanded="state === 'open'"
          :aria-label="name"
          class="flex h-8 shrink-0 items-center gap-1.5 rounded-2xl pl-[7px] text-sm font-medium whitespace-nowrap text-highlighted tabular-nums transition-[background-color,scale] duration-150 ease-(--ease-out) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-inverted active:scale-[0.97] motion-reduce:active:scale-100"
          :class="[state !== 'open' && 'hover:bg-elevated', labelled || waiting ? 'pr-3' : 'pr-[7px]']"
          data-page-island-trigger
          :data-waiting="waiting || undefined"
          type="button"
          @click="press"
        >
          <span v-if="count" aria-hidden="true" class="flex -space-x-1">
            <UAvatar
              v-for="face in faces"
              :key="face.name"
              :alt="face.name"
              class="size-[18px] text-[8px] ring-1 ring-(--ui-bg)"
              :src="face.image ?? undefined"
            />
          </span>
          <UIcon v-else aria-hidden="true" class="ml-px size-4" name="i-mingcute-edit-2-line" />
          <span v-if="labelled || waiting" class="min-w-0 truncate">{{ labelled ? hint : waiting }}</span>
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
    </Transition>
  </div>
</template>
