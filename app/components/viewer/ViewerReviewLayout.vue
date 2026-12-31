<script setup lang="ts">
import { Workbench } from "vite-hub/ui"
import "vite-hub/ui/styles/core.css"

type Tab =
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
  actions: []
  activity: []
  details: []
  shortcuts: []
  peek: []
}>()
const Icon = resolveComponent("Icon")
const all = [
  { id: "chat", label: "Chat", icon: () => h(Icon, { name: "i-mingcute-chat-1-line" }) },
  { id: "preview", label: "Preview", icon: () => h(Icon, { name: "i-mingcute-eye-2-line" }) },
  { id: "review", label: "Pull request", icon: () => h(Icon, { name: "i-mingcute-github-line" }) },
  { id: "ticket", label: "Ticket", icon: () => h(Icon, { name: "i-mingcute-flag-1-line" }) },
  { id: "diff", label: "Diff", icon: () => h(Icon, { name: "i-mingcute-code-line" }) },
  { id: "comments", label: "All comments", icon: () => h(Icon, { name: "i-mingcute-chat-1-line" }) },
  { id: "timeline", label: "Timeline", icon: () => h(Icon, { name: "i-mingcute-history-line" }) },
  { id: "activity", label: "Activity", icon: () => h(Icon, { name: "i-mingcute-history-line" }) },
  { id: "details", label: "Details", icon: () => h(Icon, { name: "i-mingcute-information-line" }) },
  { id: "actions", label: "Tools", icon: () => h(Icon, { name: "i-mingcute-settings-6-line" }) },
  { id: "shortcuts", label: "Shortcuts", icon: () => h(Icon, { name: "i-mingcute-keyboard-line" }) },
]
const homeSurface = computed(() =>
  props.home
    ? {
        id: "home",
        label: props.home === "site" ? "Preview" : "Document",
        icon: () => h(Icon, { name: props.home === "site" ? "i-mingcute-eye-2-line" : "i-mingcute-document-2-line" }),
        mainOnly: props.home === "site",
      }
    : undefined,
)
const mounted = useMounted()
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
  close()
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
          v-for="surface in surfaces.filter((item) => item.id !== 'home')"
          :key="surface.id"
          type="button"
          class="flex flex-col items-center gap-2 rounded-xl border border-default p-4 text-sm text-toned transition-colors hover:bg-elevated hover:text-highlighted"
          @click="workbench?.openSurface(surface.id)"
        >
          <component :is="surface.icon" class="size-5" />
          {{ surface.label }}
        </button>
      </div>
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
#drop-review :deep([data-slot="workbench-panel"]:has(.launcher) [data-slot="workbench-new-tab"]) {
  display: none;
}
#drop-review[data-inbox-panel] :deep([data-slot="workbench-panel-header"]) {
  border-bottom: 0;
}
#drop-review[data-inbox-panel] :deep([data-slot="workbench-panel-toggle"]:not([data-action])) {
  display: none;
}
#drop-review[data-inbox-panel]:not([data-phone-sheet]) :deep([data-slot="workbench-tab"]) {
  border-radius: 6px;
  height: 1.5rem;
  font-size: 0.75rem;
}
#drop-review[data-inbox-panel] :deep([data-slot="workbench-tab"][data-active]) {
  background: var(--ui-bg-elevated);
}
</style>
