<script setup lang="ts">
import { Workbench } from "vite-hub/ui"
import "vite-hub/ui/styles/core.css"

type Tab =
  | `thread:${string}`
  | "preview"
  | "review"
  | "ticket"
  | "diff"
  | "timeline"
  | "comments"
  | "chat"
  | "actions"
  | "activity"
  | "details"
  | "shortcuts"
const props = defineProps<{
  tab: Tab | "launcher" | null
  review: boolean
  ticket: boolean
  hasComments: boolean
  chat: boolean
  preview?: boolean
  home?: string
  phoneSheet?: boolean
  actions?: boolean
  inbox?: boolean
  details?: boolean
  shortcuts?: boolean
  threads: readonly ChatThread[]
}>()
const emit = defineEmits<{
  launcher: []
  close: []
  preview: []
  review: []
  ticket: []
  diff: []
  timeline: []
  comments: []
  chat: []
  thread: [id: string]
  actions: []
  activity: []
  details: []
  shortcuts: []
  peek: []
}>()
const Icon = resolveComponent("Icon")
const glyph = (name: string) => (attrs: Record<string, unknown>) => h(Icon, { ...attrs, name })
const all = [
  { id: "chat", label: "Chat", icon: glyph("i-mingcute-chat-1-line") },
  { id: "preview", label: "Preview", icon: glyph("i-mingcute-eye-2-line") },
  { id: "review", label: "Pull request", icon: glyph("i-mingcute-github-line") },
  { id: "ticket", label: "Ticket", icon: glyph("i-mingcute-flag-1-line") },
  { id: "diff", label: "Diff", icon: glyph("i-mingcute-code-line") },
  { id: "comments", label: "All comments", icon: glyph("i-mingcute-chat-1-line") },
  { id: "timeline", label: "Timeline", icon: glyph("i-mingcute-history-line") },
  { id: "activity", label: "Activity", icon: glyph("i-mingcute-history-line") },
  { id: "details", label: "Details", icon: glyph("i-mingcute-information-line") },
  { id: "actions", label: "Tools", icon: glyph("i-mingcute-settings-6-line") },
  { id: "shortcuts", label: "Shortcuts", icon: glyph("i-mingcute-keyboard-line") },
]
const homeSurface = computed(() =>
  props.home
    ? {
        id: "home",
        label: props.home === "site" ? "Preview" : "Document",
        icon: glyph(props.home === "site" ? "i-mingcute-eye-2-line" : "i-mingcute-document-2-line"),
        mainOnly: props.home === "site",
      }
    : undefined,
)
const mounted = useMounted()
const threadSurfaces = computed(() =>
  (props.chat && mounted.value ? props.threads : []).map((thread) => ({
    id: `thread:${thread.id}`,
    label: thread.title,
    icon: () => h(Icon, { name: "i-mingcute-message-4-line" }),
  })),
)
const listedThreads = computed(() =>
  props.threads.filter((thread) => thread.replies).sort((a, b) => Number(a.done) - Number(b.done) || b.at - a.at),
)
const surfaces = computed(() => [
  ...(homeSurface.value ? [homeSurface.value] : []),
  ...(props.review || props.ticket || props.preview || (props.chat && mounted.value)
    ? all.filter(({ id }) =>
        id === "preview"
          ? props.preview
          : id === "review" || id === "diff" || id === "timeline"
            ? props.review
            : id === "ticket"
              ? props.ticket
              : id === "comments"
                ? props.hasComments
                : id === "actions"
                  ? props.actions
                  : id === "activity" || id === "details"
                    ? props.details
                    : id === "shortcuts"
                      ? props.shortcuts
                      : props.chat,
      )
    : []),
  ...threadSurfaces.value,
])
const workbench = useTemplateRef<{
  $el: HTMLElement
  openSurface: (id: string) => void
  closeSurface: (id: string) => void
  locateSurface: (id: string) => { kind: string } | null
}>("workbench")
const placed = (id: Tab) => ["column", "window"].includes(workbench.value?.locateSurface(id)?.kind ?? "")
const mountComments = computed((previous?: boolean) => previous || props.tab === "comments")
const mountTimeline = computed((previous?: boolean) => previous || props.tab === "timeline" || placed("timeline"))
const panelOpen = computed(() => !!props.tab && workbench.value?.locateSurface(props.tab)?.kind !== "column")
watch(
  () => props.tab,
  (tab, previous) => {
    if (!tab || previous) return
    if (props.phoneSheet) {
      panel()?.setAttribute("tabindex", "-1")
      return panel()?.focus({ preventScroll: true })
    }
    document
      .querySelector<HTMLElement>('#drop-review [data-slot="workbench-tabs"] [role="tab"][aria-selected="true"]')
      ?.focus()
  },
  { flush: "post" },
)
const panel = () => workbench.value?.$el.querySelector<HTMLElement>('[data-slot="workbench-panel"]')
const sheet = usePhoneSheet({
  panel,
  open: () => Boolean(props.phoneSheet && panelOpen.value),
  peek: () => emit("peek"),
  show: () => emit("chat"),
  hide: () => emit("close"),
})
const activeSurface = computed(() => {
  if (props.tab === "launcher") return null
  return props.tab ?? (sheet.held.value ? "chat" : null)
})
const keyboard = useKeyboardOpen()
watch([keyboard, () => props.phoneSheet], ([up, phone], _, cleanup) => {
  const viewport = window.visualViewport
  const root = workbench.value?.$el
  if (!up || !phone || !viewport || !root) return
  const sync = () => {
    root.style.setProperty("--sheet-top", `${viewport.offsetTop}px`)
    root.style.setProperty(
      "--sheet-bottom",
      `${Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height)}px`,
    )
  }
  sync()
  const stop = useEventListener(viewport, ["resize", "scroll"], sync)
  cleanup(() => {
    stop()
    root.style.removeProperty("--sheet-top")
    root.style.removeProperty("--sheet-bottom")
  })
})
const close = () => (props.phoneSheet ? sheet.settle(false) : emit("close"))
function escape(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  if (!(event.target instanceof Element) || !event.target.closest('[data-slot="workbench-panel"]')) return
  event.preventDefault()
  event.stopPropagation()
  if (activeSurface.value?.startsWith("thread:")) emit("chat")
  else close()
}
function grip(event: PointerEvent) {
  if (!props.phoneSheet || !(event.target instanceof Element)) return
  const header = event.target.closest('[data-slot="workbench-panel-header"]')
  if (event.target.matches('[data-slot="workbench-panel"]') || (header && !event.target.closest("button")))
    sheet.handle.pointerdown(event)
}
defineExpose({
  sheet,
  commentsPlaced: computed(() => placed("comments")),
  closeTab: (id: Tab) => workbench.value?.closeSurface(id),
})
</script>

<template>
  <Workbench
    id="drop-review"
    ref="workbench"
    :surfaces="surfaces"
    :home="homeSurface?.id"
    panel-label="Review panel"
    :default-width="384"
    :storage-key="home ? `drop-review-columns-${home}` : 'drop-review-tabs'"
    :surface="activeSurface"
    :panel-open="panelOpen"
    keep-mounted
    :data-inbox-panel="inbox || undefined"
    :data-phone-sheet="phoneSheet || undefined"
    :data-sheet-held="sheet.held.value || undefined"
    @keydown.esc="escape"
    @pointerdown="grip"
    @pointermove="sheet.handle.pointermove"
    @pointerup="sheet.handle.pointerup"
    @pointercancel="sheet.handle.pointercancel"
    @update:surface="
      !$event
        ? emit('launcher')
        : $event.startsWith('thread:')
          ? emit('thread', $event.slice(7))
          : $event === 'preview'
            ? emit('preview')
            : $event === 'review'
              ? emit('review')
              : $event === 'ticket'
                ? emit('ticket')
                : $event === 'diff'
                  ? emit('diff')
                  : $event === 'timeline'
                    ? emit('timeline')
                    : $event === 'chat'
                      ? emit('chat')
                      : $event === 'actions'
                        ? emit('actions')
                        : $event === 'activity'
                          ? emit('activity')
                          : $event === 'details'
                            ? emit('details')
                            : $event === 'shortcuts'
                              ? emit('shortcuts')
                              : emit('comments')
    "
    @update:panel-open="$event ? emit('launcher') : emit('close')"
  >
    <template v-if="!activeSurface" #launcher>
      <div class="launcher grid grid-cols-2 gap-2 p-4">
        <button
          v-for="surface in surfaces.filter((item) => item.id !== 'home' && !item.id.startsWith('thread:'))"
          :key="surface.id"
          type="button"
          class="flex flex-col items-center gap-2 rounded-xl border border-default p-4 text-sm text-toned transition-colors hover:bg-elevated hover:text-highlighted"
          @click="workbench?.openSurface(surface.id)"
        >
          <component :is="surface.icon" class="size-5" />
          {{ surface.label }}
        </button>
      </div>
      <section v-if="listedThreads.length" aria-labelledby="launcher-threads" class="px-4 pb-4">
        <h3 id="launcher-threads" class="px-2 pb-1 text-xs font-medium text-muted">Threads</h3>
        <button
          v-for="thread in listedThreads"
          :key="thread.id"
          type="button"
          class="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-start text-sm text-toned hover:bg-elevated hover:text-highlighted pointer-coarse:h-11"
          @click="workbench?.openSurface(`thread:${thread.id}`)"
        >
          <Icon
            class="size-4 shrink-0 text-muted"
            :name="thread.done ? 'i-mingcute-check-line' : 'i-mingcute-message-4-line'"
          />
          <span class="min-w-0 flex-1 truncate">{{ thread.title }}</span>
          <span v-if="thread.done" class="sr-only">Done</span>
          <span
            v-if="thread.unread"
            class="rounded-full bg-info px-1.5 text-xs/[17px] font-semibold text-inverted tabular-nums"
            >{{ thread.unread }} new</span
          >
          <span
            v-else
            :aria-label="thread.replies === 1 ? '1 reply' : `${thread.replies} replies`"
            class="text-muted tabular-nums"
            >{{ thread.replies }}</span
          >
        </button>
      </section>
    </template>
    <slot v-if="!home" />
    <template v-if="home" #surface-home><slot /></template>
    <template v-if="preview" #surface-preview><slot name="preview" /></template>
    <template #surface-review>
      <div class="min-h-0 flex-1 overflow-y-auto"><slot name="review" :placed="placed('review')" /></div>
    </template>
    <template v-if="review" #surface-diff><slot name="diff" :placed="placed('diff')" /></template>
    <template v-if="ticket" #surface-ticket><slot name="ticket" /></template>
    <template v-if="review && mountTimeline" #surface-timeline
      ><slot name="timeline" :placed="placed('timeline')"
    /></template>
    <template v-if="hasComments" #surface-comments>
      <slot
        v-if="mountComments || placed('comments')"
        name="comments"
        :shown="tab === 'comments' || placed('comments')"
      />
    </template>
    <template v-if="chat" #surface-chat><slot name="chat" /></template>
    <template v-for="thread in threadSurfaces" #[`surface-${thread.id}`]>
      <slot name="thread" :id="thread.id.slice(7)" />
    </template>
    <template v-if="details" #surface-activity><slot name="activity" :placed="placed('activity')" /></template>
    <template v-if="details" #surface-details><slot name="details" :placed="placed('details')" /></template>
    <template v-if="shortcuts" #surface-shortcuts><slot name="shortcuts" :placed="placed('shortcuts')" /></template>
    <template v-if="actions" #surface-actions><slot name="actions" /></template>
    <template v-if="phoneSheet" #panel-controls>
      <button aria-label="Close" class="sheet-close" type="button" @click="close">
        <Icon class="size-5" name="i-mingcute-down-line" />
      </button>
    </template>
  </Workbench>
</template>

<style scoped>
#drop-review :deep([data-slot="workbench-panel-header"]) {
  --vh-ui-radius: 0.5rem;
}
#drop-review :deep([data-slot="workbench-panel"]:has(.launcher) [data-slot="workbench-new-tab"]) {
  display: none;
}
#drop-review[data-inbox-panel] :deep([data-slot="workbench-panel-toggle"]:not([data-action])) {
  display: none;
}
</style>
