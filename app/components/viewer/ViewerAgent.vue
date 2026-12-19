<script setup lang="ts">
import { CommentReply } from "vite-hub/ui"
import { knownAgent } from "#shared/agents"
import type { AgentMessageStatus } from "#shared/agent-thread"
import type { DropComment } from "#shared/types"

const { drop, comments, shown } = defineProps<{ drop: string; comments: DropComment[]; shown: boolean }>()
const emit = defineEmits<{ openComment: [comment: DropComment] }>()
const { user, people } = injectDropComments()!
const notify = useNotify()
const now = useRelativeNow()
const { conversation, following, problem, refresh, send, press, start, cancel, pick } = useAgentConversation(
  drop,
  () => shown,
  () => user.value!,
)
const composer = useTemplateRef<{
  focus: () => void
  attach: (comment: DropComment) => void
  suggest: (text: string) => void
}>("composer")
const confirmBox = useTemplateRef<HTMLElement>("confirmBox")
const { action, error: actionError, pressing, ask, confirm, dismiss } = useAgentAction(conversation, refresh, press)
watch(
  () => action.value?.id,
  (id) => id && void nextTick(() => confirmBox.value?.focus()),
)
async function confirmAction() {
  if (!(await confirm())) {
    if (!action.value && actionError.value) notify.alert("Couldn’t send", actionError.value)
    return
  }
  list.value?.scrollTo({ top: 0 })
  composer.value?.focus()
}
function cancelAction() {
  dismiss()
  composer.value?.focus()
}
defineExpose({
  focus: () => composer.value?.focus(),
  attach: (comment: DropComment) => composer.value?.attach(comment),
  ask,
  suggest(text: string) {
    composer.value?.suggest(text)
    announced.value = "The page suggested a message"
  },
})

const toolOf = (harness?: string) => (harness && (knownAgent(harness)?.label ?? harness)) || "Agent session"
const responsible = computed(() => conversation.value?.responsible)
const machine = computed(() => conversation.value?.machine)
const pickedBy = computed(
  () =>
    ({ owner: "Picked by you", agent: "Picked by the agent", publish: "" })[responsible.value?.pickedBy ?? "publish"],
)
const sessions = computed(() => {
  const listed = (conversation.value?.sessions ?? []).map((item) => ({
    value: item.session,
    label: `${toolOf(item.harness)} ${shortSession(item.session)}`,
    description: `Published ${timeAgo(item.lastPublishedAt, now.value)}`,
  }))
  const current = responsible.value
  if (!current || listed.some(({ value }) => value === current.session)) return listed
  return [
    { value: current.session, label: `${toolOf(current.harness)} ${shortSession(current.session)}`, description: "" },
    ...listed,
  ]
})
async function choose(session: string) {
  try {
    await pick(session)
  } catch (error) {
    notify.alert("Couldn’t change the session", errorText(error))
  }
}

const numbered = computed(() => new Map(comments.map((comment) => [comment.n, comment])))
const lineOf = (status: AgentMessageStatus["status"]) => ({
  line: agentStatusLine(status, machine.value!.online, machine.value!.signIn),
  failing: isFailing(status, machine.value!.signIn),
})
const rows = computed(() =>
  (conversation.value?.thread ?? []).map((item) => {
    const { status, via } = conversation.value!.statuses[item.id] ?? {}
    return {
      ...item,
      message: toMessage(`agent:${drop}`, item, item.id),
      status,
      via,
      ...(status ? lineOf(status) : { line: undefined, failing: false }),
    }
  }),
)
const answers = computed(() =>
  (conversation.value?.answers ?? []).map((answer) => ({
    ...answer,
    ...lineOf(answer.status),
    line: answerStatusLine(answer.status, machine.value!.online, machine.value!.signIn),
  })),
)
const items = computed(() =>
  [
    ...rows.value.map((row) => ({ key: row.id, at: row.createdAt, row, answer: undefined })),
    ...answers.value.map((answer) => ({
      key: `answer:${answer.questionId}`,
      at: answer.sentAt,
      row: undefined,
      answer,
    })),
  ].sort((a, b) => a.at - b.at),
)
const files = computed(() => new Map(rows.value.flatMap((row) => row.attachments.map((file) => [file.id, file]))))
const attachmentUrl = (key: string) => {
  const file = files.value.get(key)
  return file && { url: file.url, name: file.filename, type: file.contentType }
}

const announced = ref("")
watch(
  () =>
    new Map([
      ...rows.value.flatMap(({ id, line }) => (line ? [[id, line] as const] : [])),
      ...answers.value.map(({ questionId, line }) => [`answer:${questionId}`, line] as const),
    ]),
  (lines, before) => {
    const changed = [...lines].filter(([id, line]) => before.size && before.get(id) !== line)
    if (changed.length) announced.value = changed.at(-1)![1]
  },
)

const live = computed(() => {
  if (!shown) return null
  return activeMessageSession(conversation.value?.statuses ?? {}) ?? following.value
})
const startedHere = ref(false)
watch(
  () => conversation.value?.start.last?.status,
  (status, before) => {
    if (before && isPendingStart(before) && status === "delivered") {
      startedHere.value = true
      announced.value = "Session started"
    }
    if (status === "ended") startedHere.value = false
  },
)
const list = useTemplateRef<HTMLElement>("list")
async function sendMessage(...message: Parameters<typeof send>) {
  const sent = send(...message)
  list.value?.scrollTo({ top: 0 })
  await sent
  startedHere.value = false
}
async function sendAgain(row: (typeof rows.value)[number]) {
  try {
    await sendMessage(...(await sendAgainInput(row)))
  } catch (error) {
    notify.alert("Couldn’t send", errorText(error))
  }
}
async function cancelMessage(id: string) {
  composer.value?.focus()
  try {
    await cancel(id)
  } catch (error) {
    notify.alert("Couldn’t cancel the message", errorText(error))
  }
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <header
      class="flex min-h-15 shrink-0 items-center gap-2 border-b border-default px-3 py-2 text-xs pointer-coarse:min-h-19"
    >
      <template v-if="conversation">
        <AgentIcon v-if="responsible" class="size-5" kind="agent" :name="responsible.harness ?? ''" />
        <div class="min-w-0 flex-1">
          <UiSelect
            v-if="sessions.length > 1 || (!responsible && sessions.length)"
            aria-label="Responsible session"
            class="-ml-2 max-w-full px-2 pe-7 font-medium text-highlighted pointer-coarse:h-11"
            :items="sessions"
            :model-value="responsible?.session ?? ''"
            size="xs"
            variant="ghost"
            @update:model-value="choose"
            >{{ sessions.find(({ value }) => value === responsible?.session)?.label ?? "Pick a session" }}</UiSelect
          >
          <p v-else class="truncate font-medium text-highlighted">{{ sessions[0]?.label ?? "No session" }}</p>
          <p class="flex items-center gap-1.5 text-muted">
            <span
              aria-hidden="true"
              class="size-1.5 shrink-0 rounded-full"
              :class="machine!.signIn ? 'bg-error' : machine!.online ? 'bg-success' : 'bg-accented'"
            />
            <span class="truncate"
              >{{
                machine!.signIn ? "Reconnect Everyplace" : `Your computer is ${machine!.online ? "online" : "offline"}`
              }}{{ pickedBy && ` · ${pickedBy}` }}</span
            >
          </p>
        </div>
        <AgentThreadLink class="shrink-0 text-muted pointer-coarse:py-3.5" :thread="responsible?.session" />
      </template>
    </header>
    <p class="sr-only" role="status">{{ announced }}</p>
    <div ref="list" class="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain wrap-anywhere">
      <p v-if="problem" class="flex shrink-0 items-center gap-1 px-3 py-1 text-xs text-error" role="alert">
        {{ problem }}
        <UiButton class="pointer-coarse:h-11" label="Try again" size="xs" variant="ghost" @click="refresh" />
      </p>
      <p v-if="conversation && !items.length" class="m-auto max-w-xs p-6 text-center text-sm text-balance text-muted">
        {{
          responsible
            ? "No messages yet. Only you and your agent can read what you write here."
            : "No session answers for this drop yet, so messages wait until one does."
        }}
      </p>
      <ol v-else-if="conversation" aria-label="Messages with your agent" class="mb-auto py-1">
        <li v-for="{ key, row, answer } in items" :key="key">
          <p v-if="answer" class="flex flex-wrap items-center gap-x-1.5 px-3 py-2 text-xs">
            <span class="text-muted">{{
              answer.question ? `Your answer to “${answer.question}”` : "Your answer"
            }}</span>
            <span :class="answer.failing ? 'text-error' : 'text-muted'">· {{ answer.line }}</span>
          </p>
          <CommentReply
            v-else-if="row"
            :attachment-url="attachmentUrl"
            :editable="false"
            :message="row.message"
            :people="people"
            size="sm"
            :user="user"
          >
            <template #footer>
              <p v-if="row.comments" class="flex flex-wrap gap-x-2 text-xs text-muted pointer-coarse:gap-x-4">
                <template v-for="n in row.comments" :key="n">
                  <button
                    v-if="numbered.has(n)"
                    :aria-label="`Open comment #${n}`"
                    class="rounded-sm tabular-nums underline hover:text-highlighted focus-visible:outline-2 focus-visible:outline-inverted pointer-coarse:-mx-2 pointer-coarse:px-2 pointer-coarse:py-3"
                    type="button"
                    @click="emit('openComment', numbered.get(n)!)"
                  >
                    #{{ n }}
                  </button>
                  <span v-else class="tabular-nums">#{{ n }}</span>
                </template>
              </p>
              <p v-if="row.action" class="text-xs text-muted">From the button “{{ row.action.label }}”</p>
              <AgentDetails :agent="row.agent" />
              <p
                v-if="row.line"
                class="flex items-center gap-1.5 text-xs"
                :class="row.failing ? 'text-error' : 'text-muted'"
              >
                {{ row.line }}
                <UiButton
                  v-if="row.status === 'ended'"
                  class="pointer-coarse:h-11"
                  label="Send again"
                  size="xs"
                  variant="ghost"
                  @click="sendAgain(row)"
                />
                <UiButton
                  v-if="row.status === 'sent' || (row.status === 'queued' && row.via && row.via !== 't3')"
                  class="pointer-coarse:h-11"
                  label="Cancel"
                  size="xs"
                  variant="ghost"
                  @click="cancelMessage(row.id)"
                />
              </p>
            </template>
          </CommentReply>
        </li>
      </ol>
    </div>
    <section
      v-if="action"
      ref="confirmBox"
      aria-labelledby="agent-action-title"
      class="flex max-h-[60%] shrink-0 flex-col gap-2 border-t border-default px-3 py-2 text-xs outline-none"
      role="group"
      tabindex="-1"
    >
      <p class="text-muted">This page asks to send your agent a message.</p>
      <p id="agent-action-title" class="font-medium text-highlighted">{{ action.label }}</p>
      <p
        class="min-h-0 overflow-y-auto overscroll-contain rounded-md bg-elevated px-2 py-1.5 text-sm whitespace-pre-wrap"
      >
        {{ action.prompt }}
      </p>
      <p v-if="actionError" class="text-error" role="alert">{{ actionError }}</p>
      <div class="flex justify-end gap-1.5">
        <UiButton class="pointer-coarse:h-11" label="Cancel" size="sm" variant="ghost" @click="cancelAction" />
        <UiButton
          class="pointer-coarse:h-11"
          label="Send to agent"
          :loading="pressing"
          size="sm"
          @click="confirmAction"
        />
      </div>
    </section>
    <ViewerAgentStart
      v-if="conversation && !action"
      :online="machine!.online"
      :can-start="machine!.canStart"
      :sign-in="machine!.signIn"
      :since="responsible?.at ?? 0"
      :start="conversation.start"
      :started="startedHere"
      :submit="start"
    />
    <ViewerAgentLive v-if="live" :key="live" :session="live" @gone="refresh" />
    <ViewerAgentComposer ref="composer" :comments="comments" :send="sendMessage" />
  </div>
</template>
