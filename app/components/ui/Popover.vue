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
import type { FocusEvents } from "~/utils/controls"
const open = defineModel<boolean>("open", { default: false })
const panel = useTemplateRef<{ $el: HTMLElement }>("panel")
function keepOnTrigger(event: Event) {
  const id = event.target instanceof Element && event.target.closest("[aria-controls]")?.getAttribute("aria-controls")
  if (id && panel.value?.$el.contains(document.getElementById(id))) event.preventDefault()
}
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
        ref="panel"
        :side-offset="6"
        :collision-padding="8"
        v-bind="content"
        @interact-outside="keepOnTrigger"
        :class="twMerge(floatingPanel, ui?.content)"
      >
        <slot name="content" :close="() => (open = false)" :open="open" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
