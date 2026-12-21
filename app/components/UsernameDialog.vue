<script setup lang="ts">
import * as v from "valibot"
import { Username, USERNAME_LIMIT, usernameFromName } from "#shared/usernames"

const open = defineModel<boolean>("open", { required: true })
const emit = defineEmits<{ closeAutoFocus: [event: Event] }>()
const { data: me } = useMe()
const notify = useNotify()
const request = useRequestFetch()
const draft = ref(me.value?.username ?? usernameFromName(me.value?.name ?? ""))
const username = computed(() => draft.value.toLowerCase())
const parsed = computed(() => v.safeParse(Username, username.value))
const unchanged = computed(() => username.value === me.value?.username)
const saving = ref(false)
const checked = ref(false)
const error = ref("")
const suggestion = ref("")
const taken = computed(() => !!suggestion.value && suggestion.value !== username.value)
const statusId = useId()
const coarse = useMediaQuery("(pointer: coarse)")
const form = useTemplateRef("form")

const checkAvailability = useDebounceFn(async (value: string, signal: AbortSignal) => {
  if (signal.aborted || saving.value) return
  try {
    const result = await request("/api/me/username", { query: { username: value }, signal })
    if (!signal.aborted && !saving.value && !error.value) suggestion.value = result.suggestion
  } catch (cause) {
    if (!signal.aborted && !saving.value) error.value = errorText(cause, "Could not check availability. Try saving.")
  }
}, 250)

watch(
  username,
  (value, _, onCleanup) => {
    error.value = ""
    suggestion.value = ""
    if (unchanged.value || !parsed.value.success) return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    void checkAvailability(value, controller.signal)
  },
  { immediate: true },
)

function focusInput() {
  form.value?.querySelector("input")?.focus()
}

async function save() {
  if (saving.value || unchanged.value) return
  checked.value = true
  if (!parsed.value.success || taken.value) return focusInput()
  saving.value = true
  error.value = ""
  try {
    const saved = await request("/api/me/username", { method: "PUT", body: { username: username.value } })
    if (me.value) me.value = { ...me.value, username: saved.username }
    notify.done(`Username saved as @${saved.username}`)
    open.value = false
  } catch (cause) {
    suggestion.value = errorData(cause, v.object({ suggestion: v.string() }))?.suggestion ?? ""
    error.value = errorText(cause)
    focusInput()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiModal
    v-model:open="open"
    title="Edit username"
    description="People can use this name to mention you in Drop. Changing it won’t affect how you sign in."
    :persistent="saving"
    :content="{ onCloseAutoFocus: (event) => emit('closeAutoFocus', event) }"
    :ui="{ content: 'max-w-sm' }"
  >
    <template #body>
      <form ref="form" class="space-y-5" @submit.prevent="save">
        <UiFormField label="Username" name="username">
          <div class="relative">
            <UiInput
              v-model="draft"
              class="w-full"
              :ui="{ base: 'ps-8 text-base' }"
              :maxlength="USERNAME_LIMIT"
              :readonly="saving"
              :aria-invalid="taken || (checked && !parsed.success) || undefined"
              :aria-describedby="statusId"
              :autofocus="!coarse"
              autocomplete="off"
              autocapitalize="none"
              spellcheck="false"
              @blur="checked = true"
            />
            <span class="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true"
              >@</span
            >
          </div>
          <div :id="statusId" role="status" class="min-h-6 text-sm text-muted">
            <span v-if="checked && !parsed.success" class="text-error">{{ parsed.issues[0].message }}</span>
            <template v-else-if="taken">
              <span class="text-error">That username is taken.</span>
              <UiButton
                variant="link"
                size="xs"
                type="button"
                class="max-w-full"
                @click="
                  draft = suggestion;
                  focusInput()
                "
              >
                <span class="truncate">Use @{{ suggestion }}</span>
              </UiButton>
            </template>
            <span v-else-if="error" class="text-error">{{ error }}</span>
            <span v-else-if="suggestion">@{{ suggestion }} is available.</span>
            <span v-else>Use letters, numbers and single hyphens.</span>
          </div>
        </UiFormField>
        <div class="flex justify-end gap-2">
          <UiButton type="button" variant="ghost" :disabled="saving" @click="open = false">Cancel</UiButton>
          <UiButton type="submit" :loading="saving" :disabled="unchanged || taken">Save</UiButton>
        </div>
      </form>
    </template>
  </UiModal>
</template>
