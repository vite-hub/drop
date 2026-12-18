<script setup lang="ts">
import type { AgentConversation } from "#shared/agent-thread"

const { start, online, canStart, signIn, since, started, submit } = defineProps<{
  start: AgentConversation["start"]
  online: boolean
  canStart: boolean
  signIn: boolean
  since: number
  started: boolean
  submit: (project: string, requestId: string) => Promise<void>
}>()
const { everyplaceOrigin } = useRuntimeConfig().public
const typed = ref<string>()
const project = computed({
  get: () => typed.value ?? start.project ?? "",
  set: (value) => (typed.value = value),
})
const OTHER = " other"
const listed = computed(() => !start.project && start.projects.length > 0)
const picked = ref<string>()
const choice = computed({
  get: () => picked.value ?? start.projects[0] ?? OTHER,
  set: (value) => (picked.value = value),
})
const choices = computed(() => [...start.projects, { value: OTHER, label: "Other project" }])
const chosen = computed(() => (listed.value && choice.value !== OTHER ? choice.value : project.value))
const error = ref<string>()
const sending = ref(false)
const id = useId()
let requestId: string | undefined

const pending = computed(() => (start.last && isPendingStart(start.last.status) ? start.last.status : null))
const failed = computed(() => {
  if (!start.last || start.last.at <= since) return
  if (start.last.status === "ended") return `${agentStatusLine("ended", online)}.`
  return ["failed", "gone"].includes(start.last.status) && "Your computer couldn’t start a session."
})
const waiting = computed(() =>
  pending.value === "sent" && !online
    ? "Waiting for your computer to start a session"
    : "Starting a session on your computer",
)

async function go() {
  const value = chosen.value.trim()
  if (!value || sending.value) return
  requestId ??= crypto.randomUUID()
  sending.value = true
  error.value = undefined
  try {
    await submit(value, requestId)
    requestId = undefined
  } catch (cause) {
    error.value = errorText(cause, "Couldn’t start a session. Try again.")
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <section
    v-if="started || pending || start.allowed"
    aria-label="Start a session"
    class="shrink-0 border-t border-default px-3 py-2 text-xs"
  >
    <p v-if="started" class="text-muted" role="status">Session started. It answers for this drop now.</p>
    <p v-else-if="signIn && (!pending || pending === 'sent')" class="text-pretty text-error" role="alert">
      Your computer can’t start sessions right now.
      <a class="underline underline-offset-4" :href="`${everyplaceOrigin}/link`" rel="noopener" target="_blank"
        >Reconnect Everyplace.</a
      >
    </p>
    <p v-else-if="!canStart && (!pending || pending === 'sent')" class="text-pretty text-muted">
      Your computer can’t start sessions.
      <a class="underline underline-offset-4" :href="`${everyplaceOrigin}/link`" rel="noopener" target="_blank"
        >Change it in Everyplace.</a
      >
    </p>
    <p v-else-if="pending" class="flex items-center gap-1.5 text-muted" role="status">
      <Icon aria-hidden="true" class="size-3.5 shrink-0 motion-safe:animate-spin" name="i-mingcute-loading-line" />
      {{ waiting }}
    </p>
    <form v-else class="flex flex-col gap-1.5" @submit.prevent="go">
      <p v-if="failed || error" class="text-error" role="alert">{{ error || failed }}</p>
      <label class="font-medium text-highlighted" :for="id">Start a session</label>
      <p class="text-pretty text-muted">Your computer starts an agent session in this project.</p>
      <div class="flex items-center gap-1.5">
        <UiSelect
          v-if="listed"
          :id="id"
          v-model="choice"
          class="min-w-0 flex-1 pointer-coarse:h-11"
          :items="choices"
          size="sm"
        />
        <UiInput
          v-else
          :id="id"
          v-model="project"
          autocomplete="off"
          class="flex-1 pointer-coarse:h-11"
          placeholder="Project folder"
          size="sm"
        />
        <UiButton
          class="pointer-coarse:h-11"
          :disabled="!chosen.trim()"
          label="Start"
          :loading="sending"
          size="sm"
          type="submit"
        />
      </div>
      <UiInput
        v-if="listed && choice === OTHER"
        v-model="project"
        aria-label="Other project"
        autocomplete="off"
        class="pointer-coarse:h-11"
        placeholder="Project name"
        size="sm"
      />
    </form>
  </section>
</template>
