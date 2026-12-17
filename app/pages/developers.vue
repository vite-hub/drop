<script setup lang="ts">
import { TEAM_DROP } from "#shared/share"
import type { WebhookGroup } from "#shared/webhooks"
import WebhookCard from "~/components/webhooks/WebhookCard.vue"
import WebhookTeamPolicy, { type PolicyMember } from "~/components/webhooks/WebhookTeamPolicy.vue"

definePageMeta({ layout: "dashboard", middleware: "auth" })
useSeoMeta({ title: "Developers" })

const route = useRoute()
const { data: list, error, refresh } = useWebhookList()
const reauth = useWebhookReauth()
const teams = useTeams()
const notify = useNotify()
const editor = useDialog(defineAsyncComponent(() => import("~/components/webhooks/WebhookEditor.vue")))

const signInAgain = computed(() => `/signin?redirect=${encodeURIComponent(route.fullPath)}`)
const groups = computed(() => list.value?.groups ?? [])
const anchor = (group: WebhookGroup) => `webhooks-${group.owner.kind === "user" ? "personal" : group.owner.id}`

const teamIds = computed(() =>
  groups.value
    .map(({ owner }) => owner)
    .filter((owner) => owner.kind === "team" && owner.id !== TEAM_DROP)
    .map(({ id }) => id),
)
const { data: rosters } = useAsyncData(
  "webhook-rosters",
  async () => {
    const entries = await Promise.all(
      teamIds.value.map(async (id) => {
        const team = await teams.full(id).catch(() => null)
        const members: PolicyMember[] = (team?.members ?? []).map((person) => ({
          userId: person.userId,
          name: person.user.name,
          role: person.role,
        }))
        return [id, members] as const
      }),
    )
    return Object.fromEntries(entries)
  },
  { server: false, default: (): Record<string, PolicyMember[]> => ({}), watch: [teamIds] },
)
const people = computed(() =>
  Object.fromEntries(
    Object.values(rosters.value)
      .flat()
      .map((person) => [person.userId, person.name]),
  ),
)

async function create(group: WebhookGroup) {
  const saved = await editor({ group })
  if (!saved) return
  notify.done("Draft saved. Nothing sent yet")
  await refresh()
}

watch(
  () => Boolean(list.value) && route.hash,
  async (hash) => {
    if (!hash) return
    await nextTick()
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" })
  },
)
</script>

<template>
  <PageShell id="developers" title="Developers">
    <div class="space-y-8">
      <UiAlert
        v-if="reauth"
        color="warning"
        icon="i-mingcute-lock-line"
        title="Sign in again to continue"
        description="Changing where your activity goes needs a sign-in from the last 10 minutes. Your drafts stay as they are."
        :actions="[{ label: 'Sign in again', color: 'neutral', to: signInAgain, size: 'sm', variant: 'outline' }]"
        close
        @update:open="(open) => !open && (reauth = false)"
      />

      <section aria-labelledby="webhooks-title" class="space-y-6">
        <div class="space-y-1">
          <h2 id="webhooks-title" class="text-sm font-medium text-highlighted">Webhooks</h2>
          <template v-if="list?.enabled">
            <p class="text-sm text-pretty text-muted">
              Drop posts a signed event with IDs only when a comment, approval or decision happens. Connect only a
              server you can verify and may share this data with.
            </p>
            <p class="text-sm text-muted">
              Only want to hear about comments and approvals? Use your
              <NuxtLink class="text-highlighted underline underline-offset-4" to="/inbox">Inbox</NuxtLink>.
            </p>
          </template>
        </div>

        <div v-if="!list && !error" class="space-y-3">
          <UiSkeleton class="h-5 w-32" />
          <UiSkeleton class="h-24 w-full rounded-lg" />
        </div>
        <div v-else-if="error" class="space-y-2 text-sm text-muted">
          <p>Couldn't load your webhooks.</p>
          <UiButton color="neutral" label="Try again" size="sm" variant="outline" @click="() => refresh()" />
        </div>
        <div
          v-else-if="list && !list.enabled"
          class="rounded-lg border border-dashed border-default px-4 py-6 text-center text-sm text-muted"
        >
          <p class="font-medium text-highlighted">Webhooks are off on this Drop</p>
          <p>Whoever runs it turns them on by listing the hosts Drop may send to.</p>
        </div>
        <template v-else-if="list">
          <section
            v-for="group in groups"
            :id="anchor(group)"
            :key="anchor(group)"
            :aria-labelledby="`${anchor(group)}-title`"
            class="scroll-mt-16 space-y-3"
          >
            <div class="flex flex-wrap items-end gap-x-3 gap-y-2">
              <div class="min-w-0 flex-1">
                <h3 :id="`${anchor(group)}-title`" class="truncate text-sm font-medium text-highlighted">
                  {{ group.owner.kind === "user" ? "Personal" : group.owner.name }}
                </h3>
                <p class="text-xs text-muted">
                  {{
                    group.owner.kind === "user"
                      ? "Activity from docs you own outside teams. Never team docs."
                      : group.owner.id === TEAM_DROP
                        ? "Activity from every doc the team can open. Never restricted docs."
                        : `Activity from ${group.owner.name}'s docs.`
                  }}
                  <span class="ms-1 whitespace-nowrap">{{ quotaText(group) }}.</span>
                </p>
              </div>
              <UiButton
                v-if="group.canManage"
                color="neutral"
                :disabled="!group.hosts.length || group.used >= group.limit"
                icon="i-mingcute-add-line"
                label="New webhook"
                size="sm"
                variant="outline"
                @click="create(group)"
              />
            </div>

            <p v-if="!group.canManage" class="text-xs text-muted">{{ cannotManage(group) }}</p>
            <p v-else-if="!group.hosts.length" class="text-xs text-muted">
              None of this team's hosts are available. Ask a team admin to update the rules.
            </p>

            <WebhookTeamPolicy
              v-if="group.owner.kind === 'team' && group.policy"
              :hosts="list.hosts"
              :members="rosters[group.owner.id] ?? []"
              :policy="group.policy"
              :team="group.owner.id"
              @saved="refresh"
            />

            <ul
              v-if="group.webhooks.length"
              class="divide-y divide-default overflow-hidden rounded-lg border border-default"
            >
              <WebhookCard
                v-for="webhook in group.webhooks"
                :key="webhook.id"
                :group="group"
                :people="people"
                :webhook="webhook"
                @changed="refresh"
              />
            </ul>
            <p v-else class="rounded-lg border border-dashed border-default px-4 py-5 text-sm text-muted">
              No webhooks yet.
              <template v-if="group.canManage && group.hosts.length"
                >A new one starts as a draft and sends nothing until you verify it.</template
              >
            </p>
          </section>
        </template>
      </section>
    </div>
  </PageShell>
</template>
