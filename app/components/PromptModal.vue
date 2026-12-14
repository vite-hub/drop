<script setup lang="ts">
import type { FormSubmitEvent } from "~/utils/controls"
import * as v from "valibot"

const {
  initial = "",
  confirmLabel = "Add",
  schema: valueSchema,
} = defineProps<{
  title: string
  label: string
  placeholder?: string
  initial?: string
  confirmLabel?: string
  schema?: v.GenericSchema<string, string>
}>()
const emit = defineEmits<{ close: [value: string | null] }>()
const formId = useId()
const schema = v.object({ value: valueSchema ?? v.pipe(v.string(), v.trim(), v.minLength(1, "Enter a value.")) })
const state = reactive({ value: initial })
const submit = (event: FormSubmitEvent<{ value: string }>) => emit("close", event.data.value)
</script>

<template>
  <UiModal :title="title" @update:open="(open) => !open && emit('close', null)">
    <template #body>
      <UiForm :id="formId" :schema="schema" :state="state" @submit="submit">
        <UiFormField :label="label" name="value">
          <UiInput v-model="state.value" autofocus class="w-full font-mono" :placeholder="placeholder" />
        </UiFormField>
      </UiForm>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UiButton label="Cancel" variant="ghost" @click="emit('close', null)" />
        <UiButton :form="formId" :label="confirmLabel" type="submit" />
      </div>
    </template>
  </UiModal>
</template>
