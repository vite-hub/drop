<script setup lang="ts">
import { inputField, formErrors } from "../../utils/field"
const props = defineProps<{
  label: string
  name?: string
  required?: boolean
  help?: string
  hint?: string
  description?: string
}>()
const id = useId()
const errors = inject(formErrors, undefined)
const error = computed(() => props.name && errors?.value[props.name])
provide(inputField, {
  id,
  name: props.name,
  invalid: computed(() => !!error.value),
  describedBy: computed(() => (error.value || props.help || props.description ? id + "-help" : undefined)),
})
</script>
<template>
  <div class="space-y-1 text-sm">
    <div class="flex items-center justify-between gap-2">
      <label class="font-medium text-highlighted" :for="id"
        >{{ label }}<span v-if="required" class="text-error"> *</span></label
      ><span v-if="hint" class="text-muted">{{ hint }}</span>
    </div>
    <p v-if="description && !error" :id="id + '-help'" class="text-muted">{{ description }}</p>
    <slot />
    <p v-if="error" :id="id + '-help'" role="alert" class="text-error">{{ error }}</p>
    <p v-else-if="help" :id="id + '-help'" class="text-muted">{{ help }}</p>
  </div>
</template>
