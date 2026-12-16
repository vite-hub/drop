<script setup lang="ts">
import {
  WEBHOOK_EVENT_INFO,
  WEBHOOK_EVENTS,
  WEBHOOK_TEMPLATES,
  type WebhookEditInput,
  type WebhookEstimate,
  type WebhookEvent,
  type WebhookGroup,
  type WebhookScope,
  type WebhookView,
  webhookPayloadExample,
} from "#shared/webhooks"
import { TEAM_DROP } from "#shared/share"
import type { DropSummary } from "#shared/types"

const { group, webhook } = defineProps<{ group: WebhookGroup; webhook?: WebhookView }>()
const emit = defineEmits<{ close: [value: WebhookView | null] }>()

const api = useWebhooks()
const confirm = useConfirm()
const reauth = useWebhookReauth()
const formId = useId()
const team = group.owner.kind === "team"
const teamDrop = group.owner.id === TEAM_DROP
const owner = team ? { kind: "team" as const, id: group.owner.id } : { kind: "user" as const }

const scopeKind: WebhookScope["kind"] = webhook?.scope.kind ?? "folder"
const state = reactive({
  name: webhook?.name ?? "",
  description: webhook?.description ?? "",
  url: "",
  events: [...(webhook?.events ?? WEBHOOK_TEMPLATES.review)],
  scopeKind,
  scopeId: webhook?.scope.id ?? undefined,
  everything: webhook?.scope.kind === "all",
})

const template = computed(() => templateOf(state.events))
function pickTemplate(value: WebhookTemplate | null | undefined) {
  if (value && value !== "custom") state.events = [...WEBHOOK_TEMPLATES[value]]
}
function toggle(event: WebhookEvent, on: boolean) {
  state.events = WEBHOOK_EVENTS.filter((item) => (item === event ? on : state.events.includes(item)))
}

const { data: mine } = useDrops()
const { data: shared } = useSharedWithMe()
const trail = shallowRef<{ title: string; children: DropSummary[] }[]>([])
const loadingFolder = ref(false)
const folderError = ref(false)
const candidates = computed<DropSummary[]>(() =>
  (
    trail.value.at(-1)?.children ?? (teamDrop ? [...mine.value, ...shared.value] : team ? shared.value : mine.value)
  ).filter(
    (drop) =>
      !drop.trashedAt &&
      !drop.quarantinedAt &&
      (teamDrop
        ? trail.value.length > 0 || drop.share !== "private"
        : team
          ? drop.team === group.owner.id
          : !drop.team),
  ),
)
const folders = computed(() =>
  candidates.value
    .filter((drop) => drop.kind === "folder")
    .map((drop) => ({ label: drop.title || drop.filename, value: drop.id })),
)
function navigate(next: typeof trail.value) {
  trail.value = next
  state.scopeId = undefined
  folderError.value = false
}
async function browse(folder: string) {
  const item = folders.value.find((entry) => entry.value === folder)
  if (!item || loadingFolder.value) return
  loadingFolder.value = true
  try {
    const children = await $fetch<DropSummary[]>("/api/drops", { query: { folder } })
    navigate([...trail.value, { title: item.label, children }])
  } catch {
    folderError.value = true
  } finally {
    loadingFolder.value = false
  }
}
const choices = computed(() => {
  const items =
    state.scopeKind === "folder"
      ? [...folders.value]
      : candidates.value
          .filter((drop) => drop.kind !== "folder")
          .map((drop) => ({ label: drop.title || drop.filename, value: drop.id }))
  if (
    webhook?.scope.id &&
    webhook.scope.kind === state.scopeKind &&
    !items.some((item) => item.value === webhook.scope.id)
  )
    items.unshift({ label: webhook.scope.title ?? "Current choice", value: webhook.scope.id })
  return items
})
const sources = computed(() => [
  { value: "drop", label: "One doc", description: "Only this doc's activity." },
  { value: "folder", label: "A folder", description: "The folder and everything in it, now and later." },
  {
    value: "all",
    label: team ? "All the team's docs" : "All your docs",
    description: team ? "Every doc in the team's folders, now and later." : "Every doc you own, now and later.",
  },
])
watch(
  () => state.scopeKind,
  (kind, before) => {
    if (kind !== before && !(webhook && webhook.scope.kind === kind)) state.scopeId = undefined
    if (kind !== "all") state.everything = false
  },
)

const scope = computed<WebhookScope | null>(() => {
  if (state.scopeKind === "all") return state.everything ? { kind: "all" } : null
  return state.scopeId ? { kind: state.scopeKind, id: state.scopeId } : null
})

const urlError = computed(() => urlProblem(state.url, group.hosts))
const newHost = computed(() => (state.url.trim() && !urlError.value ? new URL(state.url.trim()).hostname : null))
const urlChanges = computed(() => Boolean(webhook && state.url.trim()))

const estimate = ref<WebhookEstimate | null>(null)
const estimating = ref(false)
const estimateFailed = ref(false)
const wanted = refDebounced(
  computed(() => (scope.value && state.events.length ? JSON.stringify([state.events, scope.value]) : "")),
  300,
)
watch(
  wanted,
  async (key) => {
    estimate.value = null
    estimateFailed.value = false
    if (!key || !scope.value) return
    estimating.value = true
    try {
      const result = await api.estimate({ owner, events: state.events, scope: scope.value })
      if (key === wanted.value) estimate.value = result
    } catch {
      if (key === wanted.value) estimateFailed.value = true
    } finally {
      if (key === wanted.value) estimating.value = false
    }
  },
  { immediate: true },
)

const sample = computed(() => JSON.stringify(webhookPayloadExample(state.events[0] ?? "approval.granted"), null, 2))

const problem = ref("")
const saving = ref(false)
const ready = computed(
  () =>
    state.name.trim() &&
    state.events.length &&
    scope.value &&
    (webhook ? !urlError.value : state.url.trim() && !urlError.value),
)

function changes(before: WebhookView): WebhookEditInput {
  const edit: WebhookEditInput = {}
  if (state.name.trim() !== before.name) edit.name = state.name.trim()
  if (state.description.trim() !== (before.description ?? "")) edit.description = state.description.trim() || null
  if (state.url.trim()) edit.url = state.url.trim()
  if (state.events.join() !== before.events.join()) edit.events = state.events
  if (scope.value && !sameScope(scope.value, before.scope)) edit.scope = scope.value
  return edit
}

async function save() {
  if (!ready.value || !scope.value) return
  problem.value = ""
  saving.value = true
  try {
    if (!webhook) {
      const description = state.description.trim()
      emit(
        "close",
        await api.create({
          owner,
          name: state.name.trim(),
          ...(description ? { description } : {}),
          url: state.url.trim(),
          events: state.events,
          scope: scope.value,
        }),
      )
      return
    }
    const edit = changes(webhook)
    if (!Object.keys(edit).length) return emit("close", null)
    if (
      edit.url &&
      !(await confirm({
        title: "Change where it sends?",
        description: `It pauses, gets a new signing secret, and needs a new test before it sends to ${newHost.value}. The old URL stops getting anything now.`,
        confirmLabel: "Change URL",
      }))
    )
      return
    try {
      emit("close", await api.edit(webhook.id, edit))
    } catch (error) {
      if (webhookErrorCode(error) !== "WEBHOOK_CONFIRM_BROADER") throw error
      if (
        !(await confirm({
          title: "Send more than before?",
          description: broader(webhook, edit),
          confirmLabel: "Send more",
        }))
      )
        return
      emit("close", await api.edit(webhook.id, { ...edit, confirm: true }))
    }
  } catch (error) {
    if (webhookErrorCode(error) === "WEBHOOK_SIGN_IN_AGAIN") reauth.value = true
    problem.value = webhookErrorText(error, errorText(error))
  } finally {
    saving.value = false
  }
}

function broader(before: WebhookView, edit: WebhookEditInput) {
  const added = (edit.events ?? []).filter((event) => !before.events.includes(event))
  const what = added.length
    ? listText(
        added.map((event) => WEBHOOK_EVENT_INFO[event].label.toLowerCase()),
        "conjunction",
      )
    : "events"
  const next = edit.scope
  const where = next
    ? ` from ${sourceText(
        next.kind === "all"
          ? { kind: "all", id: null, title: null }
          : { ...next, title: choices.value.find((item) => item.value === next.id)?.label ?? null },
        group.owner.kind,
      )}`
    : ""
  return `${before.host} will start getting ${what}${where}. It applies as soon as you confirm.`
}

const estimateText = computed(() => {
  const result = estimate.value
  if (!result) return null
  const docs = result.scope === "drop" ? "1 doc" : plural(result.documents, "doc", "docs")
  const later = result.futureDocuments ? ", plus any added later" : ""
  const activity = result.activity
    ? `${plural(result.activity.count, "event", "events")} in the last 24 hours${result.activity.partial ? " (a partial count)" : ""}.`
    : "No activity count yet."
  return `${docs} now${later}. ${activity}`
})
</script>

<template>
  <UiModal
    :title="webhook ? `Edit ${webhook.name}` : 'New webhook'"
    :description="
      webhook
        ? 'A name or description changes at once. Fewer events or a smaller source apply at once too.'
        : 'Saving makes an inactive draft and sends nothing. You test it next.'
    "
    :ui="{ content: 'sm:max-w-2xl wrap-anywhere' }"
    @update:open="(open) => !open && emit('close', null)"
  >
    <template #body>
      <form :id="formId" class="space-y-6" @submit.prevent="save">
        <div class="grid gap-4 sm:grid-cols-2">
          <UiFormField label="Name" required>
            <UiInput v-model="state.name" autofocus class="w-full" :maxlength="80" placeholder="Project status" />
          </UiFormField>
          <UiFormField label="Description" hint="Optional">
            <UiInput
              v-model="state.description"
              class="w-full"
              :maxlength="280"
              placeholder="Updates the status board"
            />
          </UiFormField>
        </div>

        <UiFormField
          :label="webhook ? 'New URL' : 'URL'"
          :required="!webhook"
          :help="
            webhook
              ? `Sends to ${webhook.host} now. Drop never shows the full URL again; to change it, enter a new one.`
              : `HTTPS only, on ${listText(group.hosts)}.`
          "
        >
          <UiInput
            v-model="state.url"
            autocomplete="off"
            class="w-full font-mono"
            inputmode="url"
            :aria-invalid="urlError ? true : undefined"
            :placeholder="`https://${group.hosts[0]}/drop-events`"
            spellcheck="false"
            type="url"
          />
          <p v-if="urlError" role="alert" class="text-xs text-error">{{ urlError }}</p>
        </UiFormField>
        <UiAlert
          v-if="urlChanges && !urlError"
          color="warning"
          icon="i-mingcute-pause-circle-line"
          title="Changing the URL pauses this webhook"
          description="It gets a new signing secret and needs a new test and code before it sends again."
          :actions="[]"
        />

        <fieldset class="space-y-3">
          <legend class="mb-2 text-sm font-medium text-highlighted">Events</legend>
          <UiRadioGroup
            :items="WEBHOOK_TEMPLATE_CHOICES"
            :model-value="template"
            orientation="horizontal"
            variant="card"
            :ui="{ fieldset: 'grid grid-cols-2 gap-2 sm:grid-cols-4', item: 'p-2.5' }"
            aria-label="Start from"
            @update:model-value="pickTemplate"
          />
          <ul class="divide-y divide-default rounded-lg border border-default">
            <li v-for="event in WEBHOOK_EVENTS" :key="event" class="px-3 py-2.5">
              <label class="flex items-start gap-2 text-sm">
                <UiCheckbox
                  :model-value="state.events.includes(event)"
                  @update:model-value="(on) => toggle(event, on === true)"
                />
                <span>
                  {{ WEBHOOK_EVENT_INFO[event].label }}
                  <code class="ml-1.5 font-mono text-xs font-normal text-muted">{{ event }}</code>
                  <span class="block text-xs text-muted">
                    {{ WEBHOOK_EVENT_INFO[event].when }}. Leaves out
                    {{ WEBHOOK_EVENT_INFO[event].excludes.toLowerCase() }}.
                  </span>
                </span>
              </label>
            </li>
          </ul>
          <p v-if="!state.events.length" class="text-xs text-error">Pick at least one event.</p>
        </fieldset>

        <fieldset class="space-y-3">
          <legend class="mb-2 text-sm font-medium text-highlighted">Source</legend>
          <UiRadioGroup
            v-model="state.scopeKind"
            :items="sources"
            variant="card"
            :ui="{ fieldset: 'grid gap-2 sm:grid-cols-3', item: 'p-2.5' }"
            aria-label="Which docs"
          />
          <div v-if="state.scopeKind !== 'all'" class="space-y-2">
            <UiButton
              v-if="trail.length"
              variant="link"
              color="neutral"
              icon="i-mingcute-arrow-up-line"
              :disabled="loadingFolder"
              @click="navigate(trail.slice(0, -1))"
              >Up from {{ trail.at(-1)?.title }}</UiButton
            >
            <UiSelectMenu
              v-if="folders.length"
              :model-value="undefined"
              :items="folders"
              placeholder="Browse inside a folder"
              aria-label="Browse inside a folder"
              class="w-full"
              :disabled="loadingFolder"
              @update:model-value="browse"
            />
            <p v-if="folderError" class="text-xs text-error">Couldn't load this folder. Try again.</p>
          </div>
          <UiSelectMenu
            v-if="state.scopeKind !== 'all'"
            :disabled="loadingFolder"
            v-model="state.scopeId"
            :aria-label="state.scopeKind === 'folder' ? 'Folder' : 'Doc'"
            class="w-full"
            :items="choices"
            :placeholder="state.scopeKind === 'folder' ? 'Pick a folder' : 'Pick a doc'"
            :search-input="{ placeholder: 'Search by name' }"
          >
            <template #empty>
              {{ state.scopeKind === "folder" ? "No folders here yet." : "No docs here yet." }}
            </template>
          </UiSelectMenu>
          <label v-else class="flex items-start gap-2 text-sm">
            <UiCheckbox v-model="state.everything" />
            <span>
              {{ team ? "Yes, send activity from every doc of the team" : "Yes, send activity from every doc I own" }}
              <span class="block text-xs text-muted"
                >Docs added later are included. Trashed, expired and quarantined docs never are.</span
              >
            </span>
          </label>
        </fieldset>

        <div class="space-y-2 rounded-lg bg-elevated/50 px-3 py-2.5 text-sm" aria-live="polite">
          <p class="flex items-center gap-2 text-highlighted">
            <Icon name="i-mingcute-chart-bar-line" class="size-4 shrink-0 text-muted" />
            <span v-if="estimating && !estimate" class="text-muted">Counting…</span>
            <span v-else-if="estimateText">{{ estimateText }}</span>
            <span v-else-if="estimateFailed" class="text-muted">Couldn't count the docs. You can still save.</span>
            <span v-else class="text-muted">Pick events and a source to see what it covers.</span>
          </p>
          <details class="group">
            <summary class="cursor-pointer text-xs text-muted select-none hover:text-highlighted">
              What your server gets
            </summary>
            <p class="mt-2 text-xs text-muted">
              A signed JSON body with IDs only: no text, titles, emails, links or authors. This one is made up.
            </p>
            <pre
              class="mt-2 overflow-x-auto rounded-md border border-default bg-default p-2.5 font-mono text-xs"
            ><code>{{ sample }}</code></pre>
          </details>
        </div>

        <UiAlert
          v-if="problem"
          color="error"
          icon="i-mingcute-warning-line"
          :title="problem"
          description=""
          :actions="[]"
        />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full items-center justify-end gap-2">
        <p v-if="!webhook" class="mr-auto hidden text-xs text-muted sm:block">Nothing is sent when you save.</p>
        <UiButton color="neutral" label="Cancel" variant="ghost" @click="emit('close', null)" />
        <UiButton
          color="neutral"
          :disabled="!ready"
          :form="formId"
          :label="webhook ? 'Save' : 'Save draft'"
          :loading="saving"
          type="submit"
        />
      </div>
    </template>
  </UiModal>
</template>
