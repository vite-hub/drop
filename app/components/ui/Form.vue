<script setup lang="ts" generic="S extends GenericSchema">
import { safeParse, type GenericSchema, type InferOutput } from "valibot"
import { formErrors } from "../../utils/field"
const props = defineProps<{ schema: S; state: object }>()
const emit = defineEmits<{ submit: [event: { data: InferOutput<S> }] }>()
const errors = ref<Record<string, string>>({})
provide(formErrors, errors)
const form = useTemplateRef("form")
function submit() {
  const result = safeParse(props.schema, props.state)
  const messages: Record<string, string> = {}
  if (result.success) emit("submit", { data: result.output })
  else for (const issue of result.issues) messages[String(issue.path?.[0]?.key)] ??= issue.message
  errors.value = messages
  if (!result.success) void nextTick(() => form.value?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus())
}
defineExpose({ submit })
</script>
<template>
  <form ref="form" novalidate @submit.prevent="submit"><slot /></form>
</template>
