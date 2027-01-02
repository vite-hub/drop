<script setup lang="ts" generic="T extends string">
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/vue/segmented-control"

const model = defineModel<T>()
const { items, manual } = defineProps<{
  items: readonly { label: string; value: T; disabled?: boolean; hint?: string }[]
  columns?: number
  compact?: boolean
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
    class="relative isolate grid gap-y-0.5 p-[3px]"
    :class="compact ? 'rounded-lg bg-elevated' : 'rounded-[10px] bg-muted ring ring-default ring-inset'"
    :style="{ gridTemplateColumns: `repeat(${columns ?? items.length}, ${compact ? 'auto' : 'minmax(0, 1fr)'})` }"
    @value-change="change"
  >
    <SegmentedControlIndicator
      class="absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) -z-10 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) bg-default shadow-xs transition-[top,left,width] duration-150 ease-out motion-reduce:transition-none"
      :class="compact ? 'rounded-sm dark:bg-accented' : 'rounded-[7px] ring ring-default dark:bg-elevated'"
    />
    <UiTooltip
      v-for="item in items"
      :key="item.value"
      disable-hoverable-content
      :disabled="!item.hint"
      :text="item.hint"
    >
      <SegmentedControlItem
        :value="item.value"
        :disabled="item.disabled"
        class="relative cursor-pointer text-center font-medium whitespace-nowrap text-muted transition-colors before:absolute before:inset-x-0 before:-inset-y-0.5 hover:text-highlighted disabled:cursor-not-allowed disabled:opacity-50 aria-checked:text-highlighted pointer-coarse:h-11"
        :class="compact ? 'h-6.5 rounded-sm px-1.5 text-xs' : 'h-7.5 rounded-[7px] px-1 text-sm'"
      >
        {{ item.label }}
      </SegmentedControlItem>
    </UiTooltip>
  </SegmentedControl>
</template>
