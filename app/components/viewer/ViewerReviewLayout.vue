<script setup lang="ts">
import { Workbench } from "vite-hub/ui"
import "vite-hub/ui/styles/core.css"

type Tab = "review" | "diff" | "comments" | "agent"
const props = defineProps<{ tab: Tab | null; review: boolean; hasComments: boolean; agent: boolean }>()
const emit = defineEmits<{ close: []; review: []; diff: []; comments: []; agent: [] }>()
const Icon = resolveComponent("Icon")
const all = [
  { id: "review", label: "GitHub Review", icon: () => h(Icon, { name: "i-mingcute-github-line" }), pinned: true },
  { id: "diff", label: "Diff", icon: () => h(Icon, { name: "i-mingcute-code-line" }), pinned: true },
  { id: "comments", label: "All comments", icon: () => h(Icon, { name: "i-mingcute-chat-1-line" }), pinned: true },
  { id: "agent", label: "Agent", icon: () => h(Icon, { name: "i-mingcute-ai-line" }), pinned: true },
]
const surfaces = computed(() =>
  props.review || props.agent
    ? all.filter(({ id }) =>
        id === "review" || id === "diff" ? props.review : id === "comments" ? props.hasComments : props.agent,
      )
    : [],
)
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
    :surface="tab ?? surfaces[0]?.id ?? 'review'"
    :panel-open="!!tab"
    keep-mounted
    @keydown.esc="escape"
    @update:surface="
      $event === 'review'
        ? emit('review')
        : $event === 'diff'
          ? emit('diff')
          : $event === 'agent'
            ? emit('agent')
            : emit('comments')
    "
    @update:panel-open="emit('close')"
  >
    <slot />
    <template #surface-review>
      <div class="min-h-0 flex-1 overflow-y-auto"><slot name="review" /></div>
    </template>
    <template v-if="review" #surface-diff><slot name="diff" /></template>
    <template v-if="hasComments" #surface-comments><slot name="comments" /></template>
    <template v-if="agent" #surface-agent><slot name="agent" /></template>
  </Workbench>
</template>
