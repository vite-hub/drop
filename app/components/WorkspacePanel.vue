<script setup lang="ts">
import { twMerge } from "tailwind-merge"
const props = defineProps<{
  id: string
  defaultSize?: number
  minSize?: number
  maxSize?: number
  split?: boolean | "lg"
  resizable?: boolean
  ui?: { body: string }
}>()
const width = props.defaultSize
  ? useCookie<number>("drop-panel-" + props.id, { default: () => props.defaultSize! })
  : ref(0)
</script>
<template>
  <div
    :id="id"
    class="relative flex min-h-0 min-w-0 flex-col"
    :class="
      split === 'lg'
        ? 'flex-1 lg:w-(--panel-width) lg:flex-none lg:shrink-0 lg:border-r lg:border-default'
        : split
          ? 'shrink-0 border-r border-default'
          : 'flex-1'
    "
    :style="split === 'lg' ? { '--panel-width': width + 'rem' } : split ? { width: width + 'rem' } : undefined"
  >
    <slot name="header" />
    <div :class="twMerge('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6', ui?.body)">
      <slot name="body"><slot /></slot>
    </div>
    <WorkspaceResize
      v-if="resizable && minSize && maxSize"
      v-model="width"
      label="Resize inbox"
      :min="minSize"
      :max="maxSize"
    />
  </div>
</template>
