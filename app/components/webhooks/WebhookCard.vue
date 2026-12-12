<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui"
import { WEBHOOK_EVENT_INFO, type WebhookGroup, type WebhookView } from "#shared/webhooks"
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
const { data: me } = useMe()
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
const codeLive = computed(
  () => webhook.status === "awaiting_code" && webhook.code && webhook.code.expiresAt > now.value,
)
const needsTest = computed(
  () =>
    webhook.status === "unverified" ||
    (webhook.status === "awaiting_code" && !codeLive.value) ||
    (webhook.status === "paused" && !webhook.verified),
)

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
  if (result.error === "timeout") return "It didn't answer within 10 seconds. The code still counts if it arrived."
  if (result.error === "redirect") return "It answered with a redirect, which Drop doesn't follow."
  if (result.error === "host") return "That host isn't allowed anymore."
  if (result.error === "network") return "Drop couldn't reach it."
  return `It answered ${result.status} in ${result.ms} ms.`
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
    description: `From now on, ${events()} from ${sourceText(webhook.scope, group.owner.kind)} go to ${webhook.host}, signed, with IDs only. Nothing from before is sent.`,
    confirmLabel: kind === "activate" ? "Activate webhook" : "Resume webhook",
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
    title: "Make a new signing secret?",
    description:
      "Drop keeps signing with the current secret until you switch, so add the new one to your server first.",
    confirmLabel: "Make secret",
  })
  if (!ok) return
  const result = await run("rotate", "Couldn't make a new secret", () => api.rotate(webhook.id))
  if (!result) return
  emit("changed")
  if (result.secret) await showSecret({ secret: result.secret, host: webhook.host, rotation: true })
}

async function switchSecret() {
  const ok = await confirm({
    title: "Sign with the new secret?",
    description: "The old secret stops working at once. Requests your server checks with it will fail.",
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
    description: `Nothing more goes to ${webhook.host}, and Drop forgets its URL and secret. Deleting doesn't give back an attempt this hour.`,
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
          ? [{ label: "Send a new test", icon: "i-mingcute-send-plane-line", onSelect: () => void sendTest() }]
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
  <li class="space-y-3 px-4 py-3.5">
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1 space-y-1">
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="truncate text-sm font-medium text-highlighted">{{ webhook.name }}</span>
          <UBadge :color="badge.color" :label="badge.label" size="sm" variant="subtle" />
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
      <UDropdownMenu :content="{ align: 'end' }" :items="menu">
        <UButton
          :aria-label="`Actions for ${webhook.name}`"
          color="neutral"
          icon="i-mingcute-more-1-fill"
          :loading="busy !== null && ['pause', 'delete', 'rotate', 'switch'].includes(busy)"
          size="sm"
          variant="ghost"
        />
      </UDropdownMenu>
    </div>

    <div
      v-if="manages && webhook.status !== 'active'"
      class="space-y-3 rounded-lg bg-elevated/50 px-3 py-2.5"
      :aria-label="`Next step for ${webhook.name}`"
      role="group"
    >
      <p class="text-sm text-toned">{{ step.hint }}</p>

      <div v-if="needsTest" class="space-y-2">
        <UButton
          color="neutral"
          icon="i-mingcute-send-plane-line"
          label="Send test"
          :loading="busy === 'test'"
          size="sm"
          @click="sendTest"
        />
        <p class="text-xs text-muted">
          Posts a code that works once, for 10 minutes, and nothing about your docs. A 200 alone doesn't verify it.
        </p>
      </div>

      <form v-else-if="codeLive" class="space-y-2" @submit.prevent="verify">
        <p v-if="testText" class="text-xs text-muted" aria-live="polite">
          {{ testText }} Find the <code class="font-mono">code</code> in the request your server got.
        </p>
        <div class="flex flex-wrap gap-2">
          <UInput
            v-model="code"
            :aria-label="`Code for ${webhook.name}`"
            autocomplete="one-time-code"
            class="w-44 font-mono"
            :color="codeError ? 'error' : undefined"
            :highlight="Boolean(codeError)"
            placeholder="Code"
            spellcheck="false"
          />
          <UButton color="neutral" :disabled="!code.trim()" label="Verify" :loading="busy === 'verify'" type="submit" />
          <UButton
            color="neutral"
            label="Send another code"
            :loading="busy === 'test'"
            variant="ghost"
            @click="sendTest"
          />
        </div>
        <p v-if="codeError" class="text-xs text-error" role="alert">{{ codeError }}</p>
      </form>

      <UButton
        v-else-if="webhook.status === 'verified'"
        color="neutral"
        icon="i-mingcute-play-circle-line"
        label="Activate webhook"
        :loading="busy === 'activate'"
        size="sm"
        @click="start('activate')"
      />
      <UButton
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
        A new secret is waiting. Switch once your server accepts it; until then Drop signs with the old one.
      </p>
      <UButton
        color="neutral"
        label="Switch to the new secret"
        :loading="busy === 'switch'"
        size="sm"
        variant="outline"
        @click="switchSecret"
      />
    </div>
  </li>
</template>
