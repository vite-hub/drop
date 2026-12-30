<script setup lang="ts">
import type { DropdownMenuItem } from "~/utils/controls"
import { WEBHOOK_EVENT_INFO, type WebhookGroup, type WebhookView } from "#shared/webhooks"
import type { Viewer } from "#shared/types"
import type { WebhookStart, WebhookTest } from "~/composables/useWebhooks"

const { webhook, group, people } = defineProps<{
  webhook: WebhookView
  group: WebhookGroup
  people: Record<string, string>
}>()
const emit = defineEmits<{ changed: [] }>()

const api = useWebhooks()
const confirm = useConfirm()
const failure = useWebhookFailure()
const notify = useNotify()
const { data: me } = useNuxtData<Viewer | null>(keys.me)
const editor = useDialog(defineAsyncComponent(() => import("./WebhookEditor.vue")))
const showSecret = useDialog(defineAsyncComponent(() => import("./WebhookSecretModal.vue")))
const history = useDialog(defineAsyncComponent(() => import("./WebhookDeliveries.vue")))

const now = useRelativeNow()
const step = computed(() => nextStep(webhook, now.value))
const badge = computed(() => STATUS_BADGE[webhook.status])
const manager = computed(() =>
  webhook.managerId === me.value?.id ? "you" : (people[webhook.managerId] ?? "someone on the team"),
)
const manages = computed(() => group.canManage && group.hosts.length > 0)
const codeLive = computed(() => liveWebhookCode(webhook, now.value))
const needsTest = computed(() => !webhook.verified && !codeLive.value)

const busy = ref<string | null>(null)
async function run<T>(name: string, title: string, action: () => Promise<T>) {
  busy.value = name
  try {
    return await action()
  } catch (error) {
    failure(title, error)
  } finally {
    busy.value = null
  }
}

const tested = ref<WebhookTest["response"] | null>(null)
const code = ref("")
const codeError = ref("")
async function sendTest() {
  codeError.value = ""
  const result = await run("test", "Couldn't send the test", () => api.test(webhook.id))
  if (!result) return
  tested.value = result.response
  emit("changed")
}
const testText = computed(() => {
  const result = tested.value
  if (!result) return null
  if (result.error === "timeout") return "Timed out after 10 seconds. The code still works if it arrived."
  if (result.error === "redirect") return "Server returned a redirect, which Drop doesn't follow."
  if (result.error === "host") return "Host is no longer allowed."
  if (result.error === "network") return "Couldn't reach the server."
  return `Responded ${result.status} in ${result.ms} ms.`
})

async function verify() {
  const value = code.value.trim()
  if (!value) return
  busy.value = "verify"
  codeError.value = ""
  try {
    await api.verify(webhook.id, value)
    code.value = ""
    tested.value = null
    notify.done("Verified")
    emit("changed")
  } catch (error) {
    codeError.value = webhookErrorText(error, errorText(error))
    if (webhookErrorCode(error) !== "WEBHOOK_CODE_WRONG") emit("changed")
  } finally {
    busy.value = null
  }
}

function events() {
  return listText(
    webhook.events.map((event) => WEBHOOK_EVENT_INFO[event].label.toLowerCase()),
    "conjunction",
  )
}

async function start(kind: "activate" | "resume") {
  const ok = await confirm({
    title: kind === "activate" ? `Activate ${webhook.name}?` : `Resume ${webhook.name}?`,
    description: `New ${events()} from ${sourceText(webhook.scope, group.owner.kind)} will be sent to ${webhook.host} (signed, IDs only). Past activity isn't sent.`,
    confirmLabel: kind === "activate" ? "Activate" : "Resume",
  })
  if (!ok) return
  const result = await run<WebhookStart>(kind, `Couldn't ${kind} it`, () =>
    kind === "activate" ? api.activate(webhook.id) : api.resume(webhook.id),
  )
  if (!result) return
  emit("changed")
  if (result.secret) await showSecret({ secret: result.secret, host: webhook.host })
  else notify.done(kind === "activate" ? "Active" : "Resumed")
}

async function rotate() {
  const ok = await confirm({
    title: "Create a new signing secret?",
    description: "Drop keeps signing with the current secret until you switch. Add the new one to your server first.",
    confirmLabel: "Create secret",
  })
  if (!ok) return
  const result = await run("rotate", "Couldn't make a new secret", () => api.rotate(webhook.id))
  if (!result) return
  emit("changed")
  if (result.secret) await showSecret({ secret: result.secret, host: webhook.host, rotation: true })
}

async function switchSecret() {
  const ok = await confirm({
    title: "Switch to new secret?",
    description: "The old secret stops working immediately. Requests checked against it will fail.",
    confirmLabel: "Switch",
  })
  if (!ok) return
  if (await run("switch", "Couldn't switch the secret", () => api.rotate(webhook.id, true))) {
    notify.done("Signing with the new secret")
    emit("changed")
  }
}

async function pause() {
  if (await run("pause", "Couldn't pause it", () => api.pause(webhook.id))) {
    notify.done("Paused")
    emit("changed")
  }
}

async function remove() {
  const ok = await confirm({
    title: `Delete ${webhook.name}?`,
    description: `Stops sending to ${webhook.host} and removes its URL and secret. This doesn't reset your hourly limit.`,
    confirmLabel: "Delete",
    destructive: true,
  })
  if (!ok) return
  if (await run("delete", "Couldn't delete it", () => api.remove(webhook.id))) {
    notify.done("Deleted")
    emit("changed")
  }
}

async function edit() {
  const saved = await editor({ group, webhook })
  if (saved) {
    notify.done(saved.status === "paused" && webhook.status !== "paused" ? "Saved and paused" : "Saved")
    emit("changed")
  }
}

const menu = computed<DropdownMenuItem[][]>(() => [
  [
    ...(manages.value ? [{ label: "Edit", icon: "i-mingcute-edit-2-line", onSelect: () => void edit() }] : []),
    {
      label: "Deliveries",
      icon: "i-mingcute-history-line",
      onSelect: () => void history({ webhook }),
    },
  ],
  manages.value
    ? [
        ...(webhook.status === "active"
          ? [{ label: "Pause", icon: "i-mingcute-pause-circle-line", onSelect: () => void pause() }]
          : []),
        ...(webhook.status !== "active" && !needsTest.value
          ? [{ label: "Send test", icon: "i-mingcute-send-plane-line", onSelect: () => void sendTest() }]
          : []),
        ...(webhook.verified || webhook.status === "active"
          ? [{ label: "Rotate secret", icon: "i-mingcute-key-2-line", onSelect: () => void rotate() }]
          : []),
      ]
    : [],
  [{ label: "Delete", icon: "i-mingcute-delete-2-line", color: "error" as const, onSelect: () => void remove() }],
])
</script>

<template>
  <li class="space-y-3 px-4 py-3">
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1 space-y-1">
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="truncate text-sm font-medium text-highlighted">{{ webhook.name }}</span>
          <UiBadge :color="badge.color" :label="badge.label" variant="subtle" />
        </p>
        <p v-if="webhook.description" class="text-sm text-pretty text-muted">{{ webhook.description }}</p>
        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs text-muted">
          <dt>Sends to</dt>
          <dd class="font-mono text-toned" :title="`Only the host is shown. The full URL stays private.`">
            {{ webhook.host }}
          </dd>
          <dt>Events</dt>
          <dd>{{ webhook.events.map((event) => WEBHOOK_EVENT_INFO[event].label).join(", ") }}</dd>
          <dt>Source</dt>
          <dd>{{ scopeText(webhook.scope, group.owner.kind) }}</dd>
          <dt>Run by</dt>
          <dd>{{ manager === "you" ? "You" : manager }}</dd>
        </dl>
      </div>
      <UiDropdownMenu :content="{ align: 'end' }" :items="menu">
        <UiButton
          :aria-label="`Actions for ${webhook.name}`"
          color="neutral"
          icon="i-mingcute-more-1-fill"
          :loading="busy !== null && ['pause', 'delete', 'rotate', 'switch'].includes(busy)"
          size="sm"
          variant="ghost"
        />
      </UiDropdownMenu>
    </div>

    <div
      v-if="manages && webhook.status !== 'active'"
      class="space-y-3 rounded-lg bg-elevated/50 px-3 py-2.5"
      :aria-label="`Next step for ${webhook.name}`"
      role="group"
    >
      <p class="text-sm text-toned">{{ step.hint }}</p>

      <div v-if="needsTest" class="space-y-2">
        <UiButton
          color="neutral"
          icon="i-mingcute-send-plane-line"
          label="Send test"
          :loading="busy === 'test'"
          size="sm"
          @click="sendTest"
        />
        <p class="text-xs text-muted">
          Posts a one-time code valid for 10 minutes (no doc data). A 200 response alone doesn't verify it.
        </p>
      </div>

      <form v-else-if="codeLive" class="space-y-2" @submit.prevent="verify">
        <p v-if="testText" class="text-xs text-muted" aria-live="polite">
          {{ testText }} Enter the <code class="font-mono">code</code> from the request.
        </p>
        <div class="flex flex-wrap gap-2">
          <UiInput
            v-model="code"
            :aria-label="`Code for ${webhook.name}`"
            autocomplete="one-time-code"
            class="w-44 font-mono"
            :aria-invalid="codeError ? true : undefined"
            :highlight="Boolean(codeError)"
            placeholder="Code"
            spellcheck="false"
          />
          <UiButton
            color="neutral"
            :disabled="!code.trim()"
            label="Verify"
            :loading="busy === 'verify'"
            type="submit"
          />
          <UiButton color="neutral" label="Resend code" :loading="busy === 'test'" variant="ghost" @click="sendTest" />
        </div>
        <p v-if="codeError" class="text-xs text-error" role="alert">{{ codeError }}</p>
      </form>

      <UiButton
        v-else-if="webhook.status === 'verified'"
        color="neutral"
        icon="i-mingcute-play-circle-line"
        label="Activate"
        :loading="busy === 'activate'"
        size="sm"
        @click="start('activate')"
      />
      <UiButton
        v-else-if="webhook.status === 'paused'"
        color="neutral"
        icon="i-mingcute-play-circle-line"
        label="Resume"
        :loading="busy === 'resume'"
        size="sm"
        @click="start('resume')"
      />
    </div>

    <div
      v-if="manages && webhook.rotating"
      class="flex flex-wrap items-center gap-3 rounded-lg bg-elevated/50 px-3 py-2.5 text-sm"
    >
      <p class="min-w-0 flex-1 text-toned">
        New secret ready. Switch after your server accepts it; Drop still signs with the old one.
      </p>
      <UiButton
        color="neutral"
        label="Switch secret"
        :loading="busy === 'switch'"
        size="sm"
        variant="outline"
        @click="switchSecret"
      />
    </div>
  </li>
</template>
