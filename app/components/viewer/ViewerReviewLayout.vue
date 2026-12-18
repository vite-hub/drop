<script setup lang="ts">
import { Workbench } from "vite-hub/ui"
import "vite-hub/ui/styles/core.css"

const props = defineProps<{ tab: "review" | "comments" | null; available: boolean; hasComments: boolean }>()
const emit = defineEmits<{ close: []; review: []; comments: [] }>()
const Icon = resolveComponent("Icon")
const all = [
  { id: "review", label: "GitHub Review", icon: () => h(Icon, { name: "i-mingcute-github-line" }), pinned: true },
  { id: "comments", label: "All comments", icon: () => h(Icon, { name: "i-mingcute-chat-1-line" }), pinned: true },
]
const surfaces = computed(() => (props.available ? all.slice(0, props.hasComments ? 2 : 1) : []))
watch(
  () => props.tab,
  (tab, previous) => {
    if (tab && !previous)
      document
        .querySelector<HTMLElement>('#drop-review [data-slot="workbench-tabs"] [role="tab"][aria-selected="true"]')
        ?.focus()
  },
  { flush: "post" },
)
// Escape inside the panel closes it, before DropViewer's page-wide Escape handler can leave zen mode or dismiss other things.
function escape(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  if (!(event.target instanceof Element) || !event.target.closest('[data-slot="workbench-panel"]')) return
  event.preventDefault()
  event.stopPropagation()
  emit("close")
}
</script>

<template>
  <Workbench
    id="drop-review"
    :surfaces="surfaces"
    panel-label="Review panel"
    :default-width="384"
    storage-key="drop-review"
    :surface="tab ?? 'review'"
    :panel-open="!!tab"
    keep-mounted
    @keydown.esc="escape"
    @update:surface="$event === 'review' ? emit('review') : emit('comments')"
    @update:panel-open="emit('close')"
  >
    <slot />
    <template #surface-review>
      <div class="min-h-0 flex-1 overflow-y-auto"><slot name="review" /></div>
    </template>
    <template v-if="hasComments" #surface-comments><slot name="comments" /></template>
  </Workbench>
</template>
