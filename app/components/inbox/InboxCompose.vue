<script setup lang="ts">
import { INBOX_MAX_BODY, INBOX_MAX_SUBJECT, type InboxSend } from "#shared/inbox"

const emit = defineEmits<{ sent: [] }>()

const delivery = useInboxDelivery()
const draft = useDraft(delivery.account, () => "compose")
const { data: drops } = useDrops()
const attachable = computed(() => drops.value.filter((drop) => drop.kind !== "folder" && drop.trashedAt === null))

const to = ref("")
const subject = ref("")
const body = ref("")
const attach = ref<"none" | "drop" | "link">("none")
const dropId = ref<string>()
const link = ref("")
const fields = [to, subject, body, attach, dropId, link] as const
let restoring = false
watch(draft.ready, (ready) => {
  restoring = true
  const saved = ready && draft.text.value ? JSON.parse(draft.text.value) : ["", "", "", "none", undefined, ""]
  fields.forEach((field, index) => {
    field.value = saved[index] ?? undefined
  })
  restoring = false
})
watch(
  fields,
  (values) => {
    if (draft.ready.value && !restoring) draft.text.value = JSON.stringify(values)
  },
  { flush: "sync" },
)
const failure = ref("")
const sending = ref(false)
const ATTACH = [
  { value: "none", label: "No attachment" },
  { value: "drop", label: "A drop" },
  { value: "link", label: "A link" },
] as const

async function submit() {
  if (sending.value) return
  failure.value = ""
  if (attach.value === "drop" && !dropId.value) return void (failure.value = "Choose the drop to attach.")
  const input: InboxSend = {
    to: to.value.trim(),
    subject: subject.value.trim(),
    body: body.value.trim(),
    kind: attach.value === "drop" ? "share" : "message",
    ...(attach.value === "drop" ? { dropId: dropId.value } : {}),
    ...(attach.value === "link" ? { link: link.value.trim() } : {}),
  }
  sending.value = true
  try {
    const saved = await draft.snapshot()
    await delivery.enqueue(`compose:${input.to}`, { kind: "message", body: input }, saved)
    draft.clear(saved)
    emit("sent")
  } catch (error) {
    failure.value = errorText(error, "Couldn't send the message. Try again.")
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <form class="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-6 sm:px-6 lg:py-10" @submit.prevent="submit">
    <p v-if="draft.error.value" role="alert" class="text-sm text-error">
      Couldn’t save your draft. Copy it before leaving.
    </p>
    <fieldset v-if="draft.ready.value || draft.error.value" :disabled="!draft.ready.value || sending" class="contents">
      <h1 class="text-lg font-semibold tracking-tight text-highlighted">New message</h1>
      <UiFormField label="To" name="to" description="The email of their Drop account.">
        <UiInput
          v-model="to"
          autocomplete="off"
          autofocus
          class="w-full"
          placeholder="name@example.com"
          required
          type="email"
        />
      </UiFormField>
      <UiFormField label="Subject" name="subject">
        <UiInput
          v-model="subject"
          class="w-full"
          :maxlength="INBOX_MAX_SUBJECT"
          placeholder="What it's about"
          required
        />
      </UiFormField>
      <UiFormField label="Message" name="body">
        <UiTextarea
          v-model="body"
          class="w-full"
          :maxlength="INBOX_MAX_BODY"
          required
          :rows="5"
          :ui="{ base: 'field-sizing-content min-h-[calc(5lh+--spacing(3))] max-h-[calc(16lh+--spacing(3))]' }"
          @keydown.meta.enter="submit"
          @keydown.ctrl.enter="submit"
        />
      </UiFormField>
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-1 text-sm font-medium text-highlighted">Attach</legend>
        <UiRadioGroup v-model="attach" class="w-full" orientation="horizontal" :items="[...ATTACH]" />
        <UiSelectMenu
          v-if="attach === 'drop'"
          v-model="dropId"
          aria-label="Drop to attach"
          class="w-full"
          :items="attachable.map((drop) => ({ value: drop.id, label: drop.title }))"
          placeholder="Choose a drop"
        />
        <UiInput
          v-else-if="attach === 'link'"
          v-model="link"
          aria-label="Link"
          class="w-full"
          pattern="https?://.+"
          placeholder="https://"
          required
          type="url"
        />
        <p v-if="attach === 'drop'" class="text-xs text-muted">Sending it doesn't change who can open it.</p>
      </fieldset>
      <p v-if="failure" class="text-sm text-error" role="alert">{{ failure }}</p>
      <div class="flex items-center justify-end gap-3">
        <span class="text-xs text-muted">Stays in Drop. No email is sent.</span>
        <UiButton label="Send" :loading="sending" trailing-icon="i-mingcute-send-plane-line" type="submit" />
      </div>
    </fieldset>
  </form>
</template>
