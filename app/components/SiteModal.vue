<script setup lang="ts">
import type { FormSubmitEvent } from "~/utils/controls"
import * as v from "valibot"
import { siteAddress, siteHost } from "#shared/review"
import { SiteSchema } from "#shared/schemas"

const emit = defineEmits<{ close: [value: { url: string; title?: string } | null] }>()
const formId = useId()
const schema = v.object({ url: SiteSchema.entries.url, title: SiteSchema.entries.title })
const state = reactive({ url: "", title: "" })
const pattern = "https://*.preview.example.com"
const placeholder = computed(() => {
  const address = siteAddress(state.url)
  return address ? siteHost(address) : "Acme previews"
})
const submit = (event: FormSubmitEvent<v.InferOutput<typeof schema>>) =>
  emit("close", { url: event.data.url, ...(event.data.title ? { title: event.data.title } : {}) })
</script>

<template>
  <UiModal
    title="New site review"
    description="People comment on the live site, and their notes land here with screenshots."
    @update:open="(open) => !open && emit('close', null)"
  >
    <template #body>
      <UiForm :id="formId" class="space-y-4" :schema="schema" :state="state" @submit="submit">
        <UiFormField
          label="Address"
          name="url"
          :help="`One origin, or a pattern like ${pattern} that covers every preview.`"
        >
          <UiInput v-model="state.url" autofocus class="w-full font-mono" :placeholder="pattern" />
        </UiFormField>
        <UiFormField label="Name" name="title" hint="Optional">
          <UiInput v-model="state.title" class="w-full" :maxlength="160" :placeholder="placeholder" />
        </UiFormField>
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
