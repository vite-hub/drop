<script setup lang="ts">
import { twMerge } from "tailwind-merge"
const props = defineProps<{
  id: string
  defaultSize?: number
  minSize?: number
  maxSize?: number
  split?: boolean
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
    class="relative flex min-h-0 min-w-0 flex-1 flex-col"
    :class="split && 'lg:w-(--panel-width) lg:flex-none lg:shrink-0 lg:border-r lg:border-default'"
    :style="split ? { '--panel-width': width + 'rem' } : undefined"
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
