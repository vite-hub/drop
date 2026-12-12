<script setup lang="ts">
import {
  PopoverRoot,
  PopoverTrigger,
  PopoverAnchor,
  PopoverPortal,
  PopoverContent,
  type PopoverContentProps,
} from "reka-ui"
import { twMerge } from "tailwind-merge"
import { floatingPanel, type FocusEvents } from "~/utils/controls"
const open = defineModel<boolean>("open", { default: false })
defineProps<{
  reference?: HTMLElement | null
  content?: PopoverContentProps & FocusEvents
  ui?: { content?: string }
}>()
</script>
<template>
  <PopoverRoot v-model:open="open">
    <PopoverAnchor v-if="reference" :reference="reference" />
    <PopoverTrigger v-if="$slots.default" as-child><slot :open="open" /></PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :side-offset="6"
        :collision-padding="8"
        v-bind="content"
        :class="twMerge(floatingPanel, ui?.content)"
      >
        <slot name="content" :close="() => (open = false)" :open="open" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
