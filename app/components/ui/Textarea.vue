<script setup lang="ts">
import { Textarea } from "@ui-sdk/vue/textarea"
import { twMerge } from "tailwind-merge"
import { inputField } from "../../utils/field"
const props = defineProps<{
  autoresize?: boolean
  maxrows?: number
  rows?: number
  variant?: string
  ui?: { base?: string }
  class?: string
}>()
const model = defineModel<string>()
const field = inject(inputField, undefined)
</script>
<template>
  <Textarea
    v-model="model"
    :id="field?.id"
    :name="field?.name"
    :aria-invalid="field?.invalid.value || undefined"
    :aria-describedby="field?.describedBy.value"
    :rows="rows"
    :style="
      autoresize
        ? { minHeight: 'calc(' + rows + 'lh + 0.875rem)', maxHeight: 'calc(' + maxrows + 'lh + 0.875rem)' }
        : undefined
    "
    :class="
      twMerge(
        'min-w-0 px-3 py-1.5',
        variant !== 'none' && 'ui-field',
        autoresize && 'field-sizing-content resize-none',
        props.class,
        ui?.base,
      )
    "
  />
</template>
