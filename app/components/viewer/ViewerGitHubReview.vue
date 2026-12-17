<script setup lang="ts">
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/vue/tabs"
import * as v from "valibot"
import type { GitHubPull } from "#shared/types"

const props = defineProps<{
  tab: "review" | "comments" | null
  hasComments: boolean
  dropId: string
  review: GitHubPull & { connected: boolean; preview?: string }
  refreshTarget: () => Promise<unknown>
}>()
const notify = useNotify()
const emit = defineEmits<{ close: []; review: []; comments: [] }>()
const panel = useTemplateRef<HTMLElement>("panel")
watch(
  () => props.tab,
  (tab, previous) => {
    if (tab && !previous) panel.value?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
  },
  { flush: "post" },
)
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
    if (props.tab === "review") emit("close")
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
  <aside
    id="drop-review"
    ref="panel"
    aria-label="Review"
    :inert="!tab"
    class="shrink-0 overflow-hidden bg-default motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out max-sm:fixed max-sm:inset-y-0 max-sm:right-0 max-sm:z-50"
    :class="tab ? 'w-96 max-sm:w-full' : 'w-0'"
    @keydown.esc.stop.prevent="emit('close')"
  >
    <Tabs
      :value="tab ?? 'review'"
      class="flex h-full w-96 flex-col border-l border-default max-sm:w-screen"
      @update:value="$event === 'review' ? emit('review') : emit('comments')"
    >
      <div class="flex h-11 shrink-0 items-center justify-between border-b border-default px-2">
        <TabsList aria-label="Review tools" class="flex h-full gap-1">
          <TabsTab
            v-for="item in hasComments ? ['review', 'comments'] : ['review']"
            :key="item"
            :value="item"
            class="inline-flex items-center gap-1.5 border-b-2 border-transparent px-2 text-sm font-medium whitespace-nowrap text-muted hover:text-default max-sm:text-xs aria-selected:border-inverted aria-selected:text-highlighted"
          >
            <Icon :name="item === 'review' ? 'i-mingcute-github-line' : 'i-mingcute-chat-1-line'" class="size-4" />
            {{ item === "review" ? "GitHub Review" : "All comments" }}
          </TabsTab>
        </TabsList>
        <UiButton
          aria-label="Close review panel"
          icon="i-mingcute-close-line"
          size="sm"
          variant="ghost"
          @click="emit('close')"
        />
      </div>
      <TabsPanel value="review" keep-mounted class="min-h-0 flex-1 overflow-y-auto">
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
              Your unsent Drop comments{{ review.preview ? " on this preview" : "" }} since your last review outside
              Drop on this pull request go in it.
            </p>
            <p v-if="problem" aria-live="polite" class="px-1 text-xs text-error">{{ problem }}</p>
            <UiButton block label="Send review" :loading="sending" size="sm" type="submit" />
          </template>
        </form>
      </TabsPanel>
      <TabsPanel v-if="hasComments" value="comments" keep-mounted class="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <slot />
      </TabsPanel>
    </Tabs>
  </aside>
</template>
