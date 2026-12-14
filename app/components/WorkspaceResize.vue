<script setup lang="ts">
const props = defineProps<{ label: string; min: number; max: number }>()
const size = defineModel<number>({ required: true })
function resize(value: number) {
  size.value = Math.min(props.max, Math.max(props.min, value))
}
function drag(event: PointerEvent) {
  const handle = event.currentTarget
  if (!(handle instanceof HTMLElement) || !handle.hasPointerCapture(event.pointerId)) return
  const left = handle.parentElement!.getBoundingClientRect().left
  resize((event.clientX - left) / parseFloat(getComputedStyle(document.documentElement).fontSize))
}
</script>
<template>
  <div
    role="separator"
    aria-orientation="vertical"
    :aria-label="label"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="size"
    tabindex="0"
    class="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none select-none after:absolute after:inset-y-0 after:left-1/2 after:w-px hover:after:bg-inverted focus-visible:after:bg-inverted"
    @pointerdown.prevent="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)"
    @pointermove="drag"
    @keydown.left.prevent="resize(size - 1)"
    @keydown.right.prevent="resize(size + 1)"
  />
</template>
