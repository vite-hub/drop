<script setup lang="ts">
import { TooltipRoot, TooltipContent, TooltipTrigger, TooltipPortal, type TooltipContentProps } from "reka-ui"
defineOptions({ inheritAttrs: false })
defineProps<{
  text?: string
  disabled?: boolean
  kbds?: string[]
  content?: TooltipContentProps
  disableHoverableContent?: boolean
}>()
</script>
<template>
  <TooltipRoot :disable-hoverable-content="disableHoverableContent" :disabled="disabled"
    ><TooltipTrigger as-child v-bind="$attrs"><slot /></TooltipTrigger>
    <TooltipPortal
      ><TooltipContent
        :side-offset="6"
        :collision-padding="8"
        v-bind="content"
        class="z-[100] flex max-w-xs items-center gap-1.5 rounded-md bg-inverted px-3 py-1.5 text-xs text-inverted"
      >
        <slot name="content">{{ text }}</slot
        ><UiKbd v-for="kbd in kbds" :key="kbd" inverted size="sm" :value="kbd" /> </TooltipContent></TooltipPortal
  ></TooltipRoot>
</template>
