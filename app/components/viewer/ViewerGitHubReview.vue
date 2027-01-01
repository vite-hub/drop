<script setup lang="ts">
import * as v from "valibot"
import type { GitHubPull, PullDrop } from "#shared/types"

const props = defineProps<{
  dropId: string
  review: GitHubPull & { connected: boolean; preview?: string }
  refreshTarget: () => Promise<unknown>
  open: boolean
}>()
const notify = useNotify()
const emit = defineEmits<{ sent: [] }>()
const connected = ref(props.review.connected)
watch(
  () => props.review.connected,
  (value) => (connected.value = value),
)

const drops = useApi<PullDrop[]>(() => `/api/drops/${props.dropId}/github-review`, {
  key: () => keys.pullDrops(props.dropId),
  query: computed(() => ({ preview: props.review.preview })),
  default: () => [],
  immediate: false,
  lazy: true,
  server: false,
})
watch([connected, () => props.open], ([isConnected, isOpen]) => isConnected && isOpen && drops.refresh(), {
  immediate: true,
})
const stateOf = (drop: PullDrop) => (drop.pending ? `${drop.pending} pending` : drop.reviewed ? "Reviewed" : "")

type Verdict = "COMMENT" | "APPROVE" | "REQUEST_CHANGES"
const verdicts: { value: Verdict; label: string; icon: string }[] = [
  { value: "COMMENT", label: "Comment", icon: "i-mingcute-chat-1-line" },
  { value: "APPROVE", label: "Approve", icon: "i-mingcute-check-circle-line" },
  { value: "REQUEST_CHANGES", label: "Request changes", icon: "i-mingcute-pencil-line" },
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
    emit("sent")
    void drops.refresh()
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
  <form class="flex flex-col gap-4 p-4" @submit.prevent="send">
    <NuxtLink
      class="truncate px-1 font-mono text-xs text-muted hover:text-default"
      external
      :href="review.url"
      target="_blank"
      >{{ review.repo }}#{{ review.number }}</NuxtLink
    >
    <template v-if="!connected">
      <p class="px-1 text-xs text-muted">Connect your GitHub account once. The review goes out as you.</p>
      <UiButton block external icon="i-mingcute-github-line" label="Connect GitHub" size="sm" :to="connectUrl" />
    </template>
    <template v-else>
      <nav v-if="drops.data.value.length > 1" aria-label="Drops in this pull request" class="flex flex-col">
        <p class="px-1 pb-1 text-xs text-muted">Drops in this pull request</p>
        <NuxtLink
          v-for="item in drops.data.value"
          :key="item.id"
          :aria-current="item.id === dropId ? 'page' : undefined"
          class="flex items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-elevated aria-[current]:font-medium"
          :to="{ path: item.path, query: { review: '1' } }"
        >
          <Icon class="size-4 shrink-0 text-muted" :name="KIND_ICONS[item.kind]" />
          <span class="truncate">{{ item.title }}</span>
          <span class="ml-auto shrink-0 text-xs text-muted">{{ stateOf(item) }}</span>
        </NuxtLink>
      </nav>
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
        :rows="5"
      />
      <p class="px-1 text-xs text-muted">
        Your unsent Drop comments{{ review.preview ? " on this preview" : "" }} since your last review outside Drop on
        this pull request go in it.
      </p>
      <p v-if="problem" aria-live="polite" class="px-1 text-xs text-error">{{ problem }}</p>
      <UiButton block label="Send review" :loading="sending" size="sm" type="submit" />
    </template>
  </form>
</template>
