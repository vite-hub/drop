<script setup lang="ts">
import { Checkbox, CheckboxIndicator } from "@ui-sdk/vue/checkbox"
const model = defineModel<boolean>()
</script>
<template>
  <Checkbox
    :model-value="model"
    class="grid size-4 shrink-0 place-items-center rounded-sm ring ring-accented ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
    :class="model && 'bg-inverted text-inverted'"
    @update:model-value="model = $event === true"
    ><CheckboxIndicator><Icon class="size-3.5" name="i-mingcute-check-line" /></CheckboxIndicator
  ></Checkbox>
</template>
