<script setup lang="ts">
import type { PickerCommand, ViewerVariants } from "~/composables/useViewerFrame"
import type { DropSummary } from "#shared/types"
import { pickerKey } from "~/utils/picker-key"

const props = defineProps<{
  drops?: Pick<DropSummary, "id" | "title" | "kind">[]
  current?: string
  canvas?: ViewerVariants
}>()
const emit = defineEmits<{ command: [command: PickerCommand, index?: number] }>()
const tabs = useTemplateRef<HTMLElement>("tabs")
watchEffect(
  () => {
    const active = props.canvas ? (props.canvas.canvas ? "canvas" : props.canvas.current) : props.current
    if (active !== undefined)
      tabs.value?.querySelector("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "nearest" })
  },
  { flush: "post" },
)
</script>
<template>
  <nav
    ref="tabs"
    @keydown="canvas && pickerKey($event, canvas.variants.length, emit)"
    :aria-label="canvas ? 'Canvas options' : 'Related drops'"
    class="flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-default px-2 text-xs [scrollbar-width:none]"
  >
    <template v-if="canvas">
      <button type="button" :aria-current="canvas.canvas ? 'page' : undefined" @click="emit('command', 'canvas')">
        <Icon name="i-mingcute-grid-line" /> Canvas
      </button>
      <button
        v-for="(item, index) in canvas.variants"
        :key="item.id"
        type="button"
        :title="item.note || item.label"
        :aria-current="!canvas.canvas && canvas.current === index ? 'page' : undefined"
        @click="emit('command', 'show', index)"
      >
        <Icon name="i-mingcute-layout-line" />
        <span class="truncate">{{ item.label || item.id }}</span>
      </button>
    </template>
    <template v-else>
      <NuxtLink
        v-for="item in drops"
        :key="item.id"
        v-memo="[item.id, item.id === current, item.kind, item.title]"
        :aria-current="item.id === current ? 'page' : undefined"
        :title="item.title"
        :to="'/drops/' + item.id"
        data-usage="related-tab"
        draggable="false"
      >
        <Icon :name="KIND_ICONS[item.kind]" />
        <span class="truncate">{{ item.title }}</span>
      </NuxtLink>
    </template>
  </nav>
</template>
<style scoped>
nav > :is(a, button) {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding-inline: 0.5rem;
  height: 1.75rem;
  max-width: 12rem;
  flex: none;
  border-radius: 0.375rem;
  color: var(--ui-text-muted);
  cursor: pointer;
}
nav > :is(a, button):hover {
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
}
nav > [aria-current="page"] {
  background: var(--ui-bg-accented);
  font-weight: 500;
  color: var(--ui-text-highlighted);
}
nav :deep(.iconify) {
  width: 0.875rem;
  height: 0.875rem;
  flex: none;
}
</style>
