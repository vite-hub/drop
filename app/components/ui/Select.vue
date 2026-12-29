<script setup lang="ts" generic="T extends string">
import {
  SelectRoot,
  SelectTrigger,
  SelectPortal,
  SelectContent,
  SelectViewport,
  SelectItem,
  SelectItemText,
  SelectItemIndicator,
  type SelectContentProps,
} from "reka-ui"
import { twMerge } from "tailwind-merge"
defineOptions({ inheritAttrs: false })
const descriptionId = useId()
const field = inject(inputField, undefined)
const model = defineModel<T>({ required: true })
const props = defineProps<{
  items: readonly (T | { value: T; label: string; description?: string; icon?: string; disabled?: boolean })[]
  disabled?: boolean
  icon?: string
  size?: string
  variant?: string
  class?: string
  content?: SelectContentProps
  ui?: Record<string, string>
}>()
const options = computed(() =>
  props.items.map((item) => (typeof item === "string" ? { label: item, value: item } : item)),
)
const current = computed(() => options.value.find((option) => option.value === model.value))
</script>
<template>
  <SelectRoot :model-value="model" :disabled="disabled" @update:model-value="model = $event as T">
    <SelectTrigger
      :id="field?.id"
      v-bind="$attrs"
      :class="
        twMerge(
          'relative inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 pe-8 text-sm focus-visible:outline-2 focus-visible:outline-inverted disabled:opacity-50',
          size === 'xs' ? 'h-7 text-xs' : size === 'sm' ? 'h-8' : 'h-9',
          variant === 'ghost'
            ? 'hover:bg-elevated data-[state=open]:bg-elevated'
            : 'bg-default ring ring-default ring-inset',
          props.class,
        )
      "
    >
      <Icon v-if="icon" :name="icon" class="size-4 shrink-0" /><span class="truncate"
        ><slot>{{ current?.label }}</slot></span
      ><Icon name="i-mingcute-down-line" class="absolute end-2 size-4" :class="ui?.trailingIcon" />
    </SelectTrigger>
    <SelectPortal
      ><SelectContent
        position="popper"
        :side-offset="5"
        :collision-padding="8"
        v-bind="content"
        :class="
          twMerge(
            floatingPanel,
            'max-h-[min(22rem,var(--reka-select-content-available-height))] min-w-(--reka-select-trigger-width) overflow-hidden',
            ui?.content,
          )
        "
        @keydown="$event.key !== 'Escape' && $event.stopPropagation()"
      >
        <SelectViewport class="p-1">
          <SelectItem
            v-for="(item, index) in options"
            :aria-describedby="item.description ? `${descriptionId}-${index}` : undefined"
            :key="item.value"
            :value="item.value"
            :disabled="item.disabled"
            class="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none data-highlighted:bg-elevated data-disabled:opacity-50"
          >
            <Icon v-if="item.icon" :name="item.icon" class="size-4 shrink-0 text-muted" :class="ui?.itemLeadingIcon" />
            <span class="min-w-0 flex-1"
              ><SelectItemText :class="ui?.itemLabel">{{ item.label }}</SelectItemText>
              <span
                v-if="item.description"
                :id="`${descriptionId}-${index}`"
                class="block text-muted"
                :class="ui?.itemDescription"
                >{{ item.description }}</span
              ></span
            >
            <SelectItemIndicator><Icon name="i-mingcute-check-line" class="size-4" /></SelectItemIndicator>
          </SelectItem> </SelectViewport></SelectContent
    ></SelectPortal>
  </SelectRoot>
</template>
