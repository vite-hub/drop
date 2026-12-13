<script setup lang="ts">
import { WEBHOOK_POLICIES, type WebhookPolicy, type WebhookTeamPolicy } from "#shared/webhooks"

export type PolicyMember = { userId: string; name: string; role: string }
const { team, policy, hosts, members } = defineProps<{
  team: string
  policy: WebhookTeamPolicy
  hosts: string[]
  members: PolicyMember[]
}>()
const emit = defineEmits<{ saved: [] }>()
const api = useWebhooks()
const confirm = useConfirm()
const failure = useWebhookFailure()
const notify = useNotify()

const state = reactive({ policy: policy.policy, delegates: [...policy.delegates], hosts: [...policy.hosts] })
watch(
  () => policy,
  (next) => Object.assign(state, { policy: next.policy, delegates: [...next.delegates], hosts: [...next.hosts] }),
)
const items = WEBHOOK_POLICIES.map((value) => ({ value, ...POLICY_INFO[value] }))
const candidates = computed(() =>
  members.filter((person) => person.role === "member").map((person) => ({ label: person.name, value: person.userId })),
)
const hostItems = computed(() => hosts.map((host) => ({ label: host, value: host })))
const same = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item))
const dirty = computed(
  () =>
    state.policy !== policy.policy ||
    (state.policy === "delegates" && !same(state.delegates, policy.delegates)) ||
    !same(state.hosts, policy.hosts),
)
const narrows = computed(() => {
  const order: WebhookPolicy[] = ["disabled", "admins", "delegates", "all"]
  const fewerPeople =
    order.indexOf(state.policy) < order.indexOf(policy.policy) ||
    (state.policy === "delegates" &&
      policy.policy === "delegates" &&
      policy.delegates.some((id) => !state.delegates.includes(id)))
  const fewerHosts =
    state.hosts.length > 0 && (!policy.hosts.length || policy.hosts.some((h) => !state.hosts.includes(h)))
  return fewerPeople || fewerHosts
})

const saving = ref(false)
async function save() {
  if (
    narrows.value &&
    !(await confirm({
      title: "Tighten the team's webhooks?",
      description:
        "Active webhooks that the new rule doesn't allow pause right away: those run by people it leaves out, and those sending to hosts you removed.",
      confirmLabel: "Save and pause those",
    }))
  )
    return
  saving.value = true
  try {
    await api.setPolicy(team, {
      policy: state.policy,
      delegates: state.policy === "delegates" ? state.delegates : [],
      hosts: state.hosts,
    })
    notify.done("Webhook rules saved")
    emit("saved")
  } catch (error) {
    failure("Couldn't save the rules", error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="space-y-4 rounded-lg border border-default p-4" @submit.prevent="save">
    <div>
      <h4 class="text-sm font-medium text-highlighted">Who sets up the team's webhooks</h4>
      <p class="text-xs text-muted">Only owners and admins see this. Owners and admins can always delete one.</p>
    </div>
    <UiRadioGroup
      v-model="state.policy"
      aria-label="Who sets up the team's webhooks"
      :items="items"
      variant="card"
      :ui="{ fieldset: 'grid gap-2 sm:grid-cols-2', item: 'p-2.5' }"
    />
    <fieldset v-if="state.policy === 'delegates'" class="space-y-2 text-sm">
      <legend class="font-medium text-highlighted">Members who may</legend>
      <p class="text-muted">Owners and admins may already.</p>
      <p v-if="!candidates.length" class="text-muted">Everyone else on the team is an owner or admin.</p>
      <div v-else class="max-h-48 space-y-2 overflow-auto">
        <label v-for="person in candidates" :key="person.value" class="flex items-center gap-2">
          <input v-model="state.delegates" type="checkbox" :value="person.value" /> {{ person.label }}
        </label>
      </div>
      <p v-if="!state.delegates.length" class="text-error">Pick at least one member, or choose Owners and admins.</p>
    </fieldset>
    <fieldset v-if="state.policy !== 'disabled'" class="space-y-2 text-sm">
      <legend class="font-medium text-highlighted">Hosts</legend>
      <p class="text-muted">
        {{ state.hosts.length ? "Only these." : `Any host this Drop allows: ${listText(hosts)}.` }}
      </p>
      <label v-for="host in hostItems" :key="host.value" class="flex items-center gap-2">
        <input v-model="state.hosts" type="checkbox" :value="host.value" /> {{ host.label }}
      </label>
    </fieldset>
    <div class="flex justify-end">
      <UiButton
        color="neutral"
        :disabled="!dirty || (state.policy === 'delegates' && !state.delegates.length)"
        label="Save rules"
        :loading="saving"
        size="sm"
        type="submit"
      />
    </div>
  </form>
</template>
