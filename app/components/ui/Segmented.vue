<script setup lang="ts" generic="T extends string">
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/vue/segmented-control"

const model = defineModel<T>()
const { items, manual } = defineProps<{
  items: readonly { label: string; value: T; disabled?: boolean }[]
  columns?: number
  manual?: boolean
}>()

function change(value: string | null, { reason }: { reason: string }) {
  if (manual && reason === "list-navigation") return
  const picked = items.find((item) => item.value === value)
  if (picked) model.value = picked.value
}
</script>

<template>
  <SegmentedControl
    :value="model"
    class="relative isolate grid gap-y-0.5 rounded-[10px] bg-muted p-[3px] ring ring-default ring-inset"
    :style="{ gridTemplateColumns: `repeat(${columns ?? items.length}, minmax(0, 1fr))` }"
    @value-change="change"
  >
    <SegmentedControlIndicator
      class="absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) -z-10 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-[7px] bg-default shadow-xs ring ring-default transition-[top,left,width] duration-150 ease-out motion-reduce:transition-none dark:bg-elevated"
    />
    <SegmentedControlItem
      v-for="item in items"
      :key="item.value"
      :value="item.value"
      :disabled="item.disabled"
      class="relative h-7.5 cursor-pointer rounded-[7px] px-1 text-center text-[13px] font-medium whitespace-nowrap text-muted transition-colors before:absolute before:inset-x-0 before:-inset-y-0.5 hover:text-highlighted disabled:cursor-not-allowed disabled:opacity-50 aria-checked:text-highlighted pointer-coarse:h-11"
    >
      {{ item.label }}
    </SegmentedControlItem>
  </SegmentedControl>
</template>
