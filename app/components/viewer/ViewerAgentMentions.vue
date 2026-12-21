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

const props = defineProps<{ dropId: string; userId: string; activity: string[] }>()
const versionTo = useVersionTo()
const notify = useNotify()
const endpoint = () => `/api/drops/${props.dropId}/agent-mentions`
const {
  data,
  refresh,
  error: loadError,
} = useApi<{ agents: Session[]; pending: Delivery[] }>(endpoint, {
  key: () => `agent-mentions:${props.userId}:${props.dropId}`,
  server: false,
  watch: [() => props.activity.join(",")],
})
const visible = useDocumentVisibility()
watch(visible, (state) => {
  if (state === "visible") void refresh()
})
useIntervalFn(() => {
  if (visible.value === "visible" && data.value?.pending.length) void refresh()
}, 30_000)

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
  return data.value?.pending.map((item) => {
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
        {{ row.thread }} · {{ row.claimed ? "Claimed by" : "Waiting for" }} {{ row.name }}
      </NuxtLink>
      <UiDropdownMenu v-if="!row.claimed && row.choices.length" :items="row.choices" :content="{ side: 'top' }">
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
</template>
