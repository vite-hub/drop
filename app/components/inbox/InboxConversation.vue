<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { INBOX_MAX_BODY, type InboxItem } from "#shared/inbox"

const { id } = defineProps<{ id: string }>()
const emit = defineEmits<{
  painted: [id: string]
  drop: [id: string]
  replied: [id: string, conversation: InboxItem[]]
}>()

const { data: me } = useMe()
const { items: inbox, markRead, refresh } = useInbox()
const conversationKey = () => keys.conversation(id)
const copy = useInboxCopy(conversationKey, (saved) => {
  if (!thread.data.value.items.length) thread.data.value = saved
})
const prepared = prefetchedOptions(conversationKey, undefined, undefined, true)
const cache = import.meta.client
  ? { ...prepared, ...copy.options, middleware: [...copy.options.middleware, ...prepared.middleware] }
  : {}
const thread = useApi<{ items: InboxItem[] }>("/api/inbox/conversation", {
  key: conversationKey,
  query: computed(() => ({ id })),
  server: false,
  lazy: true,
  ...cache,
  default: () => ({ items: [] }),
})
const items = computed(() => thread.data.value.items)
watchEffect(
  () => {
    if (items.value.length || thread.status.value === "success" || thread.error.value) emit("painted", id)
  },
  { flush: "post" },
)
const feed = computed(() => inbox.value.filter((item) => item.conversationId === id))
watch(
  [items, feed],
  ([list, visible], [previousList, previousFeed]) => {
    if (!list.length) return
    if (visible !== previousFeed && conversationNeedsRefresh(list, visible)) {
      void thread.refresh()
      return
    }
    if (list !== previousList) void markRead(list)
  },
  { immediate: true },
)
const subject = computed(() => items.value.find((item) => item.subject)?.subject ?? "Message")
const writer = (author: InboxItem["author"]) => (author.id === me.value?.id ? "You" : author.name)
const agentLine = ({ agent, model, via }: InboxItem["author"]) =>
  agent ? [agent, model, via ? `via ${via}` : ""].filter(Boolean).join(" · ") : ""
const other = computed(() => items.value.find((item) => item.author.id !== me.value?.id)?.author.name)

const deciding = ref<"accept" | "ignore">()
const notify = useNotify()
async function decide(item: InboxItem, action: "accept" | "ignore") {
  if (deciding.value || !item.access?.actionable) return
  deciding.value = action
  try {
    const { dropId } = await $fetch<{ dropId: string }>("/api/inbox/access", {
      method: "POST",
      body: { action, itemId: item.id },
    })
    await refreshNuxtData([keys.sharedWithMe, keys.drop(dropId), keys.access(dropId)])
  } catch (error) {
    notify.fail("Couldn't update access", error)
  } finally {
    await Promise.all([thread.refresh(), refresh()])
    deciding.value = undefined
  }
}

const delivery = useInboxDelivery()
const draft = useDraft(delivery.account, () => `reply:${id}`)
const { text: reply, ready, error: draftError } = draft
const queued = computed(() =>
  delivery.entries.value.flatMap(({ id: key, input, error, paused }) =>
    input.kind === "message" && input.body.conversationId === id ? [{ key, text: input.body.body, error, paused }] : [],
  ),
)
const submitted = new Map<string, InboxItem[]>()
delivery.onSent((key) => {
  const original = submitted.get(key)
  if (original) emit("replied", id, original)
  submitted.delete(key)
})
const failure = ref("")
const sending = ref(false)
async function submit() {
  const body = reply.value.trim()
  if (!body || sending.value) return
  sending.value = true
  failure.value = ""
  const conversationId = id
  try {
    const original = items.value
    const saved = await draft.snapshot()
    const key = await delivery.enqueue(
      `message:${conversationId}`,
      { kind: "message", body: { conversationId, body } },
      saved,
    )
    submitted.set(key, original)
    draft.clear(saved)
  } catch (error) {
    failure.value = errorText(error, "Couldn't send the reply. Try again.")
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-10">
    <p v-if="copy.at.value" class="text-xs text-muted">
      Offline copy from {{ new Date(copy.at.value).toLocaleString() }}
    </p>
    <div class="flex items-center justify-between gap-2">
      <h1 class="text-lg font-semibold text-balance text-highlighted">{{ subject }}</h1>
      <slot />
    </div>
    <p v-if="thread.status.value === 'error'" class="text-sm text-error" role="alert">
      Couldn't load this conversation.
      <UiButton label="Try again" size="xs" variant="link" @click="thread.refresh()" />
    </p>
    <p v-else-if="!items.length" class="text-sm text-muted">
      {{ thread.status.value === "success" ? "This conversation is no longer available." : "Loading…" }}
    </p>
    <ol v-else class="flex flex-col gap-5" aria-label="Messages">
      <li v-for="item in items" :key="item.id" class="flex flex-col gap-1.5">
        <p class="flex items-baseline gap-2 text-xs text-muted">
          <AuthorAvatar :author="item.author" />
          <span class="text-sm font-medium text-highlighted">{{ writer(item.author) }}</span>
          <span v-if="item.author.agent" class="truncate">{{ agentLine(item.author) }}</span>
          <RelativeTime class="tabular-nums" format="short" :at="item.createdAt" />
        </p>
        <p class="text-sm break-words whitespace-pre-wrap text-default">{{ item.body }}</p>
        <div v-if="item.access?.actionable" class="flex items-center gap-2 py-1">
          <UiButton
            :disabled="!!deciding"
            label="Accept"
            :loading="deciding === 'accept'"
            @click="decide(item, 'accept')"
          />
          <UiButton
            :disabled="!!deciding"
            label="Ignore"
            :loading="deciding === 'ignore'"
            variant="outline"
            @click="decide(item, 'ignore')"
          />
        </div>
        <p v-else-if="item.access" class="text-xs text-muted" role="status">
          {{
            { pending: "Waiting for a response", accepted: "Accepted", ignored: "Ignored", revoked: "Access removed" }[
              item.access.state
            ]
          }}
        </p>
        <button
          v-if="item.drop"
          class="flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-md border border-default px-2 py-1 text-xs text-toned outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
          type="button"
          @click="emit('drop', item.drop.id)"
        >
          <Icon class="size-3.5 shrink-0 text-muted" name="i-mingcute-document-2-line" />
          <span class="truncate">{{ item.drop.title }}</span>
        </button>
        <a
          v-if="item.link"
          class="flex w-fit max-w-full items-center gap-1.5 text-xs text-toned underline decoration-dimmed underline-offset-2 hover:text-highlighted"
          :href="item.link"
          rel="noopener noreferrer"
          target="_blank"
        >
          <Icon class="size-3.5 shrink-0" name="i-mingcute-link-line" />
          <span class="truncate">{{ item.link }}</span>
        </a>
      </li>
    </ol>
    <div v-for="row in queued" :key="row.key" class="rounded-lg bg-elevated p-3 text-sm">
      <p class="whitespace-pre-wrap">{{ row.text }}</p>
      <p class="text-xs text-muted" role="status">{{ row.error || (row.paused ? "Sign in to send" : "Pending") }}</p>
    </div>
    <p v-if="draftError" class="text-sm text-error" role="alert">Couldn't save your draft. Copy it before leaving.</p>
    <form v-if="items.length" class="flex flex-col gap-2" @submit.prevent="submit">
      <UiTextarea
        v-model="reply"
        :disabled="!ready || sending"
        :aria-label="other ? `Reply to ${other}` : 'Reply'"
        class="w-full"
        :maxlength="INBOX_MAX_BODY"
        :placeholder="other ? `Reply to ${other}…` : 'Reply…'"
        :rows="3"
        :ui="{ base: 'field-sizing-content min-h-[calc(3lh+--spacing(3))] max-h-[calc(12lh+--spacing(3))]' }"
        @keydown.meta.enter="submit"
        @keydown.ctrl.enter="submit"
      />
      <p v-if="failure" class="text-sm text-error" role="alert">{{ failure }}</p>
      <div class="flex justify-end">
        <UiButton
          :disabled="!reply.trim()"
          label="Reply"
          :loading="sending"
          trailing-icon="i-mingcute-send-plane-line"
          type="submit"
        />
      </div>
    </form>
  </div>
</template>
