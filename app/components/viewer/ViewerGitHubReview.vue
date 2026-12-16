<script setup lang="ts">
import * as v from "valibot"
import type { GitHubPull } from "#shared/types"

const props = defineProps<{
  dropId: string
  review: GitHubPull & { connected: boolean; preview?: string }
  refreshTarget: () => Promise<unknown>
}>()
const notify = useNotify()
const open = ref(false)
const connected = ref(props.review.connected)
watch(
  () => props.review.connected,
  (value) => (connected.value = value),
)

type Verdict = "COMMENT" | "APPROVE" | "REQUEST_CHANGES"
const verdicts: { value: Verdict; label: string; icon: string }[] = [
  { value: "COMMENT", label: "Comment", icon: "i-mingcute-chat-1-line" },
  { value: "APPROVE", label: "Approve", icon: "i-mingcute-check-circle-line" },
  { value: "REQUEST_CHANGES", label: "Request changes", icon: "i-mingcute-edit-line" },
]
const verdict = ref<Verdict>("COMMENT")
watch([() => props.review.repo, () => props.review.number], () => (verdict.value = "COMMENT"))
const message = ref("")
const sending = ref(false)
const problem = ref("")
const connectUrl = computed(() => `/api/github-review/connect?drop=${encodeURIComponent(props.dropId)}`)

const ConnectFailure = v.object({ data: v.object({ data: v.object({ connect: v.literal(true) }) }) })
const TargetFailure = v.object({ data: v.object({ data: v.object({ targetChanged: v.literal(true) }) }) })
const needsConnect = (error: unknown) => v.is(ConnectFailure, error)

async function send() {
  if (sending.value) return
  sending.value = true
  problem.value = ""
  const { repo, number, preview } = props.review
  try {
    const sent = await $fetch<{ url: string; comments: number }>(`/api/drops/${props.dropId}/github-review`, {
      method: "POST",
      body: { target: { repo, number }, preview, event: verdict.value, message: message.value },
    })
    open.value = false
    message.value = ""
    const count = sent.comments ? ` with ${sent.comments} ${sent.comments === 1 ? "comment" : "comments"}` : ""
    notify.say(`Review sent${count}`, {
      icon: "i-mingcute-github-line",
      action: { label: "Open", onClick: () => window.open(sent.url, "_blank", "noopener") },
    })
  } catch (error) {
    if (needsConnect(error)) connected.value = false
    problem.value = errorText(error, "Couldn't send the review.")
    if (v.is(TargetFailure, error)) {
      verdict.value = "COMMENT"
      await props.refreshTarget().catch(() => undefined)
    }
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <UiPopover
    v-model:open="open"
    :content="{ align: 'center', side: 'top', sideOffset: 8 }"
    :ui="{ content: 'w-[min(22rem,calc(100vw-1rem))] rounded-[12px]' }"
  >
    <UiButton
      class="shrink-0"
      data-usage="github-review"
      icon="i-mingcute-github-line"
      label="Review"
      size="xs"
      variant="ghost"
    />
    <template #content>
      <form class="flex flex-col gap-3 p-3" @submit.prevent="send">
        <div class="flex items-center justify-between gap-2 pl-1">
          <h2 class="text-sm font-medium text-highlighted">Review on GitHub</h2>
          <NuxtLink
            class="truncate font-mono text-xs text-muted hover:text-default"
            external
            :href="review.url"
            target="_blank"
            >{{ review.repo }}#{{ review.number }}</NuxtLink
          >
        </div>
        <template v-if="!connected">
          <p class="px-1 text-xs text-muted">Connect your GitHub account once. The review goes out as you.</p>
          <UiButton block external icon="i-mingcute-github-line" label="Connect GitHub" size="sm" :to="connectUrl" />
        </template>
        <template v-else>
          <UiRadioGroup
            v-model="verdict"
            aria-label="Verdict"
            :items="verdicts"
            :ui="{ fieldset: 'gap-0' }"
            variant="list"
          />
          <UiTextarea
            v-model="message"
            aria-label="Message"
            autoresize
            :maxrows="8"
            placeholder="Message (optional)"
            :rows="2"
          />
          <p class="px-1 text-xs text-muted">
            Your unsent Drop comments{{ review.preview ? " on this preview" : "" }} since your last review outside Drop
            on this pull request go in it.
          </p>
          <p v-if="problem" aria-live="polite" class="px-1 text-xs text-error">{{ problem }}</p>
          <UiButton block label="Send review" :loading="sending" size="sm" type="submit" />
        </template>
      </form>
    </template>
  </UiPopover>
</template>
