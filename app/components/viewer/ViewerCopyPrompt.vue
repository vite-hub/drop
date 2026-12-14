<script setup lang="ts">
import type { CopyValue } from "vite-hub/ui"

const props = defineProps<{ value: CopyValue; count: number; errors?: number }>()
const what = computed(() => {
  const comments = props.count
    ? `${props.count === 1 ? "the comment" : `the ${props.count} comments`} that wait for an answer`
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
  <UiTooltip :text="tip">
    <DropCopyButton v-bind="button" :value="value">
      <span class="hidden sm:inline">Copy prompt</span>
    </DropCopyButton>
  </UiTooltip>
</template>
