<script setup lang="ts">
import { Input } from "@ui-sdk/vue/input"
import { inject } from "vue"
import { twMerge } from "tailwind-merge"
import { inputField } from "../../utils/field"
defineOptions({ inheritAttrs: false })
const model = defineModel<string>()
const field = inject(inputField, undefined)
const props = withDefaults(
  defineProps<{
    icon?: string
    size?: "sm" | "md" | "lg"
    ui?: { base?: string }
    highlight?: boolean
    class?: string
  }>(),
  { size: "md" },
)
</script>
<template>
  <span class="relative inline-flex min-w-0" :class="props.class">
    <Icon
      v-if="icon"
      :name="icon"
      class="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-dimmed"
    />
    <Input
      v-model="model"
      :id="field?.id"
      :name="field?.name"
      :aria-invalid="field?.invalid.value || undefined"
      :aria-describedby="field?.describedBy.value"
      v-bind="$attrs"
      :class="
        twMerge(
          'ui-field min-w-0 w-full px-3',
          size === 'sm' ? 'h-8' : size === 'lg' ? 'h-10' : 'h-9',
          icon && 'ps-9',
          highlight && 'border-error',
          ui?.base,
        )
      "
    />
    <slot name="trailing" />
  </span>
</template>
