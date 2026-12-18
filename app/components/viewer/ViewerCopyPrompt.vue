<script setup lang="ts">
import type { CopyValue } from "vite-hub/ui"

const props = defineProps<{ value: CopyValue; count: number; errors?: number; named: boolean; shortcut?: string }>()
const what = computed(() => {
  const comments = props.count
    ? `${props.count === 1 ? "the comment" : `all ${props.count} comments`} waiting for an answer`
    : ""
  const errors = props.errors ? (props.errors === 1 ? "the page error" : `the ${props.errors} page errors`) : ""
  return [comments, errors].filter(Boolean).join(" and ")
})
const tip = computed(() => `Ask your agent to address ${what.value}`)
const button = {
  "aria-label": "Copy prompt for your agent",
  color: "neutral",
  "data-usage": "copy-prompt",
  icon: "i-mingcute-copy-2-line",
  size: "xs",
  variant: "ghost",
} as const
</script>

<template>
  <UiTooltip :text="tip" :kbds="shortcut ? [shortcut] : undefined">
    <DropCopyButton
      v-bind="button"
      :value="value"
      :label="named ? 'Copy prompt' : undefined"
      :aria-keyshortcuts="shortcut"
      :data-pill-icon="named ? undefined : ''"
    />
  </UiTooltip>
</template>
