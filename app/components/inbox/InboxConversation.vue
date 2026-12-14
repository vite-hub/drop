<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { INBOX_MAX_BODY, type InboxItem } from "#shared/inbox"

const { id } = defineProps<{ id: string }>()
const emit = defineEmits<{ drop: [id: string] }>()

const { data: me } = useMe()
const { send, items: inbox, markRead } = useInbox()
const thread = useApi<{ items: InboxItem[] }>("/api/inbox/conversation", {
  key: () => keys.conversation(id),
  query: computed(() => ({ id })),
  server: false,
  lazy: true,
  default: () => ({ items: [] }),
})
const items = computed(() => thread.data.value.items)
const latest = computed(() => inbox.value.find((item) => item.conversationId === id)?.id)
watch(
  [items, latest],
  ([list, newest], [, previous]) => {
    if (!list.length) return
    if (newest && newest !== previous && !list.some((item) => item.id === newest)) {
      void thread.refresh()
      return
    }
    void markRead(list)
  },
  { immediate: true },
)
const subject = computed(() => items.value.find((item) => item.subject)?.subject ?? "Message")
const writer = (author: InboxItem["author"]) => (author.id === me.value?.id ? "You" : author.name)
const agentLine = ({ agent, model, via }: InboxItem["author"]) =>
  agent ? [agent, model, via ? `via ${via}` : ""].filter(Boolean).join(" · ") : ""
const other = computed(() => items.value.find((item) => item.author.id !== me.value?.id)?.author.name)

const reply = ref("")
const failure = ref("")
const sending = ref(false)
async function submit() {
  const body = reply.value.trim()
  if (!body || sending.value) return
  sending.value = true
  failure.value = ""
  try {
    await send({ conversationId: id, body })
    reply.value = ""
    await thread.refresh()
  } catch (error) {
    failure.value = errorText(error, "Couldn't send the reply. Try again.")
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-10">
    <div class="flex items-center justify-between gap-2">
      <h1 class="text-lg font-semibold text-balance text-highlighted">{{ subject }}</h1>
      <slot />
    </div>
    <p v-if="thread.status.value === 'error'" class="text-sm text-error" role="alert">
      Couldn't load this conversation.
      <UButton color="neutral" label="Try again" size="xs" variant="link" @click="thread.refresh()" />
    </p>
    <p v-else-if="!items.length" class="text-sm text-muted">Loading…</p>
    <ol v-else class="flex flex-col gap-5" aria-label="Messages">
      <li v-for="item in items" :key="item.id" class="flex flex-col gap-1.5">
        <p class="flex items-baseline gap-2 text-xs text-muted">
          <AuthorAvatar :author="item.author" />
          <span class="text-sm font-medium text-highlighted">{{ writer(item.author) }}</span>
          <span v-if="item.author.agent" class="truncate">{{ agentLine(item.author) }}</span>
          <RelativeTime class="tabular-nums" format="short" :at="item.createdAt" />
        </p>
        <p class="text-sm break-words whitespace-pre-wrap text-default">{{ item.body }}</p>
        <button
          v-if="item.drop"
          class="flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-md border border-default px-2 py-1 text-xs text-toned outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
          type="button"
          @click="emit('drop', item.drop.id)"
        >
          <UIcon class="size-3.5 shrink-0 text-muted" name="i-mingcute-document-2-line" />
          <span class="truncate">{{ item.drop.title }}</span>
        </button>
        <a
          v-if="item.link"
          class="flex w-fit max-w-full items-center gap-1.5 text-xs text-toned underline decoration-dimmed underline-offset-2 hover:text-highlighted"
          :href="item.link"
          rel="noopener noreferrer"
          target="_blank"
        >
          <UIcon class="size-3.5 shrink-0" name="i-mingcute-link-line" />
          <span class="truncate">{{ item.link }}</span>
        </a>
      </li>
    </ol>
    <form class="flex flex-col gap-2" @submit.prevent="submit">
      <UTextarea
        v-model="reply"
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
        <UButton
          color="neutral"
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
