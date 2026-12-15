<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { AgentDraftDetail } from "#shared/types"

const props = defineProps<{ draft: AgentDraftDetail }>()
defineEmits<{ back: [] }>()
const writer = computed(() => props.draft.agent?.name ?? props.draft.author.name)
const face = computed(() => (props.draft.agent ?? props.draft.author).image ?? undefined)
</script>

<template>
  <div
    aria-live="polite"
    class="draft-tab pointer-events-auto flex max-w-full min-w-0 shrink-0 items-center gap-1.5 border border-default bg-default py-0.5 pr-0.5 pl-2 text-xs text-muted"
    data-draft-tab
    data-state="tab"
    role="status"
  >
    <span aria-hidden="true" class="relative flex size-1.5 shrink-0">
      <span class="absolute inset-0 rounded-full bg-primary motion-safe:animate-ping" />
      <span class="relative size-1.5 rounded-full bg-primary" />
    </span>
    <UiAvatar :alt="writer" class="size-4 shrink-0 text-[7px]" :src="face" />
    <span class="min-w-0 truncate">
      <span class="font-medium text-toned">{{ writer }}</span>
      <template v-if="draft.agent"> ({{ draft.author.name }})</template> is writing v{{ draft.version }}
      <template v-if="draft.agent?.model"> · {{ draft.agent.model }}</template>
      <template v-if="draft.agent?.via"> · via {{ draft.agent.via }}</template>
      · <RelativeTime format="short" :at="draft.updatedAt" />
    </span>
    <AgentThreadLink class="shrink-0" :thread="draft.agent?.thread" />
    <UiButton class="shrink-0" :label="`Back to v${draft.base}`" size="xs" variant="ghost" @click="$emit('back')" />
  </div>
</template>

<style scoped>
.draft-tab {
  position: relative;
  z-index: 1;
  margin-bottom: calc(-1 * var(--tab-overlap, 0px));
  padding-bottom: var(--tab-tuck, 0px);
  border-radius: 8px;
}
</style>
