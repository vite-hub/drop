<script setup lang="ts">
import { Toggle } from "@ui-sdk/vue/toggle"
import type { EditorTool } from "~/utils/editor-tools"

defineProps<{ tool: EditorTool; pressed?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ run: [event: Event] }>()
</script>

<template>
  <UiTooltip :content="{ side: 'top', sideOffset: 8 }" :kbds="tool.tooltip.kbds" :text="tool.tooltip.text">
    <Toggle
      :aria-label="tool.tooltip.text"
      data-slot="comment-selection-bar-action"
      :pressed="pressed ?? false"
      :disabled="disabled"
      @click="emit('run', $event)"
    >
      <Icon :name="tool.icon" />
    </Toggle>
  </UiTooltip>
</template>
