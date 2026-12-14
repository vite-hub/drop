<script setup lang="ts" generic="T extends string">
import { RadioGroup, Radio, RadioIndicator } from "@ui-sdk/vue/radio"
import { useId } from "vue"
import { twMerge } from "tailwind-merge"
const id = useId()
const model = defineModel<T | null>()
defineProps<{
  items: readonly { label: string; value: T; description?: string; disabled?: boolean }[]
  legend?: string
  variant?: string
  orientation?: string
  ui?: { legend?: string; fieldset?: string; item?: string }
}>()
</script>
<template>
  <RadioGroup
    :model-value="model ?? undefined"
    :aria-labelledby="legend ? id : undefined"
    :class="twMerge('flex gap-2', orientation === 'horizontal' ? 'flex-row gap-4' : 'flex-col', ui?.fieldset)"
    @update:model-value="model = $event as T"
  >
    <span v-if="legend" :id="id" :class="ui?.legend">{{ legend }}</span>
    <label
      v-for="item in items"
      :key="item.value"
      :class="
        twMerge(
          'flex cursor-pointer items-start gap-2 text-sm',
          variant === 'card' && 'rounded-lg border border-default',
          ui?.item,
        )
      "
      :for="id + '-' + item.value"
    >
      <Radio
        :id="id + '-' + item.value"
        :value="item.value"
        :disabled="item.disabled"
        :data-state="model === item.value ? 'checked' : 'unchecked'"
        class="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full ring ring-accented ring-inset focus-visible:outline-2 focus-visible:outline-offset-2"
        :class="model === item.value && 'bg-inverted'"
        ><RadioIndicator class="size-1.5 rounded-full bg-default"
      /></Radio>
      <span
        ><span class="font-medium"><slot name="label" :item="item">{{ item.label }}</slot></span>
        <span v-if="item.description" class="block text-muted"
          ><slot name="description" :item="item">{{ item.description }}</slot></span
        ></span
      >
    </label>
  </RadioGroup>
</template>
