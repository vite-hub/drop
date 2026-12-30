<script setup lang="ts">
type Session = { id: string; name: string; username: string }
type Delivery = {
  id: string
  agentId: string
  version: number
  messageId: string
  comment?: number
  question?: string
  claimed: boolean
}
type Current = { name: string; state: "listening" | "working" | "closed"; endsIn: number }

const props = defineProps<{ dropId: string; userId: string; version: number; activity: string[] }>()
const versionTo = useVersionTo()
const notify = useNotify()
const endpoint = () => `/api/drops/${props.dropId}/agent-mentions`
const {
  data,
  refresh,
  error: loadError,
} = useApi<{ agents: Session[]; pending: Delivery[]; current?: Current }>(endpoint, {
  key: () => `agent-mentions:${props.userId}:${props.dropId}`,
  server: false,
  watch: [() => props.activity.join(","), () => props.version],
})
const visible = useDocumentVisibility()
watch(visible, (state) => {
  if (state === "visible") void refresh()
})
onMounted(() =>
  useLiveInbox(
    () => props.userId,
    () => `agent-mentions:${props.dropId}`,
    () => void refresh(),
  ),
)
const lapse = useTimeoutFn(
  () => {
    if (visible.value === "visible") void refresh()
  },
  () => data.value?.current?.endsIn ?? 0,
  { immediate: false },
)
watch(data, (value) => (value?.current?.endsIn ? lapse.start() : lapse.stop()), { immediate: true })

const session = computed(() => data.value?.current)
const saving = ref<string>()
async function reassign({ id, agentId }: Delivery, to: string) {
  if (saving.value) return
  saving.value = id
  try {
    await $fetch(endpoint(), { method: "PUT", body: { id, agentId, to } })
  } catch (error) {
    notify.fail("Couldn’t reassign the mention", error)
  } finally {
    await refresh()
    saving.value = undefined
  }
}

const rows = computed(() => {
  const agents = data.value?.agents ?? []
  const waiting = data.value?.pending.filter(({ claimed }) => !claimed)
  return waiting?.map((item) => {
    const current = agents.find(({ id }) => id === item.agentId)
    const thread = item.question ? `question=${encodeURIComponent(item.question)}` : `comment=${item.comment}`
    return {
      ...item,
      to: `${versionTo(item)}&${thread}&reply=${encodeURIComponent(item.messageId)}`,
      thread: item.question ? `Question #${item.question}` : `Comment #${item.comment}`,
      name: current ? `${current.name} @${current.username}` : "your agent",
      choices: agents
        .filter(({ id }) => id !== item.agentId)
        .map(({ id, name, username }) => ({ label: `${name} @${username}`, onSelect: () => reassign(item, id) })),
    }
  })
})
</script>

<template>
  <div v-if="rows?.length" aria-label="Pending agent mentions" class="max-h-28 overflow-y-auto px-3 pb-2" role="region">
    <div v-for="row in rows" :key="row.id" class="flex items-center gap-2 text-xs">
      <NuxtLink class="min-w-0 flex-1 truncate text-muted hover:underline" :to="row.to">
        {{ row.thread }} · Waiting for {{ row.name }}
      </NuxtLink>
      <UiDropdownMenu v-if="row.choices.length" :items="row.choices" :content="{ side: 'top' }">
        <UiButton
          :aria-label="`Reassign ${row.thread} from ${row.name}`"
          :disabled="!!saving"
          :loading="saving === row.id"
          label="Reassign"
          size="xs"
          variant="link"
        />
      </UiDropdownMenu>
    </div>
  </div>
  <UiButton
    v-else-if="loadError"
    class="mx-3 mb-2"
    label="Retry loading agent mentions"
    size="xs"
    variant="link"
    @click="refresh()"
  />
  <p
    v-if="session"
    class="mx-3 mb-2.5 flex min-h-6 items-center gap-5 text-xs text-muted"
    data-agent-status
    role="status"
  >
    <AgentState :state="session.state">
      <span class="grid size-6 place-items-center rounded-full bg-elevated">
        <AgentIcon class="size-3.5" kind="agent" :name="session.name" />
      </span>
    </AgentState>
    <AgentWorking v-if="session.state === 'working'" :name="session.name" />
    <span v-else>
      <strong class="font-medium text-highlighted">{{ session.name }}</strong>
      is {{ session.state }}<template v-if="session.state === 'closed'">. It reads messages when it opens.</template>
    </span>
  </p>
</template>
