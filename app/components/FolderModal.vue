<script setup lang="ts">
import type { FormSubmitEvent } from "~/utils/controls"
import * as v from "valibot"
import { FolderSchema } from "#shared/schemas"

const { offerTeam = false, team = false } = defineProps<{ offerTeam?: boolean; team?: boolean; inside?: string }>()
const emit = defineEmits<{ close: [value: { title: string; description?: string; team: boolean } | null] }>()
const formId = useId()
const schema = v.object({ title: FolderSchema.entries.title, description: FolderSchema.entries.description })
const state = reactive({ title: "", description: "", team })
const submit = (event: FormSubmitEvent<v.InferOutput<typeof schema>>) =>
  emit("close", {
    title: event.data.title,
    ...(event.data.description ? { description: event.data.description } : {}),
    team: state.team,
  })
</script>

<template>
  <UiModal
    :title="inside ? `New folder in ${inside}` : 'New folder'"
    @update:open="(open) => !open && emit('close', null)"
  >
    <template #body>
      <UiForm :id="formId" class="space-y-4" :schema="schema" :state="state" @submit="submit">
        <UiFormField label="Name" name="title">
          <UiInput v-model="state.title" autofocus class="w-full" :maxlength="160" placeholder="Meeting notes" />
        </UiFormField>
        <UiFormField
          label="Description"
          name="description"
          hint="Optional"
          help="What goes in it and how to name it. Agents read this to file drops here."
        >
          <UiTextarea
            v-model="state.description"
            class="w-full"
            :maxlength="2000"
            placeholder="One doc per call, named YYYY-MM-DD-topic"
            :rows="3"
            :ui="{ base: 'field-sizing-content min-h-[calc(3lh+--spacing(3))] max-h-[calc(10lh+--spacing(3))]' }"
          />
        </UiFormField>
        <UiSwitch
          v-if="offerTeam"
          v-model="state.team"
          description="Everyone adds to it and finds it under Team. Only admins rename, describe, or share it."
          label="The team's folder"
        />
      </UiForm>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UiButton label="Cancel" variant="ghost" @click="emit('close', null)" />
        <UiButton :form="formId" label="Create" type="submit" />
      </div>
    </template>
  </UiModal>
</template>
