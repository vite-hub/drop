<script setup lang="ts">
import type { WebhookView } from "#shared/webhooks"

const { webhook } = defineProps<{ webhook: WebhookView }>()
const emit = defineEmits<{ close: [] }>()
const api = useWebhooks()
const confirm = useConfirm()
const failure = useWebhookFailure()
const notify = useNotify()

const { data, status, error, refresh } = useAsyncData(
  `webhook-deliveries:${webhook.id}`,
  () => api.deliveries(webhook.id),
  { server: false, default: () => null },
)
const deliveries = computed(() => data.value?.deliveries ?? [])
const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

const replaying = ref<string | null>(null)
async function replay(id: string) {
  if (
    !(await confirm({
      title: "Send this event again?",
      description: `It goes to ${webhook.host} as a new delivery with the same event ID, and only if the event is still allowed.`,
      confirmLabel: "Send again",
    }))
  )
    return
  replaying.value = id
  try {
    await api.replay(webhook.id, id)
    notify.done("Queued again")
    await refresh()
  } catch (cause) {
    failure("Couldn't send it again", cause)
  } finally {
    replaying.value = null
  }
}
</script>

<template>
  <UiModal
    :ui="{
      content: 'inset-y-0 end-0 left-auto max-h-none h-dvh translate-x-0 translate-y-0 rounded-none wrap-anywhere',
    }"
    :title="`Deliveries · ${webhook.name}`"
    :description="`To ${webhook.host}. Drop keeps sent deliveries for 7 days and failed ones for 30.`"
    @update:open="(open) => !open && emit('close')"
  >
    <template #body>
      <div v-if="status === 'pending' && !data" class="space-y-2">
        <UiSkeleton v-for="row in 4" :key="row" class="h-14 w-full" />
      </div>
      <div v-else-if="error" class="space-y-2 text-sm text-muted">
        <p>Couldn't load the deliveries.</p>
        <UiButton color="neutral" label="Try again" size="sm" variant="outline" @click="() => refresh()" />
      </div>
      <p v-else-if="!deliveries.length" class="text-sm text-muted">
        Nothing sent yet. Deliveries show here as activity happens.
      </p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
        <li v-for="item in deliveries" :key="item.id" class="flex items-start gap-3 px-3 py-2.5">
          <div class="min-w-0 flex-1 space-y-0.5">
            <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <UiBadge
                :color="DELIVERY_BADGE[item.status].color"
                :label="DELIVERY_BADGE[item.status].label"
                variant="subtle"
              />
              <code class="font-mono text-xs text-highlighted">{{ item.type }}</code>
            </p>
            <p class="text-xs text-muted">
              <time :datetime="new Date(item.occurredAt).toISOString()">{{ when.format(item.occurredAt) }}</time>
              · {{ item.httpStatus ? `HTTP ${item.httpStatus}` : "No answer" }}
              <template v-if="item.durationMs !== null"> · {{ item.durationMs }} ms</template>
              · {{ plural(item.attempts, "try", "tries") }}
            </p>
            <p class="truncate font-mono text-xs text-dimmed" :title="item.eventId">{{ item.eventId }}</p>
          </div>
          <UiButton
            v-if="canReplay(item, webhook)"
            :aria-label="`Send ${item.type} from ${when.format(item.occurredAt)} again`"
            color="neutral"
            label="Send again"
            :loading="replaying === item.id"
            variant="outline"
            @click="replay(item.id)"
          />
        </li>
      </ul>
      <p v-if="webhook.status !== 'active' && deliveries.length" class="mt-3 text-xs text-muted">
        Resume the webhook to send an event again.
      </p>
    </template>
  </UiModal>
</template>
