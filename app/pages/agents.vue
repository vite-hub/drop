<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { TabsItem } from "~/utils/controls"
import { PLAN_TEMPLATE } from "#shared/plan-template"

definePageMeta({ middleware: () => void useAgentList() })

useSeoMeta({ title: "Agents" })

const origin = useRequestURL().origin
const server = `${origin}/mcp`
const MCP_SNIPPETS = mcpSnippets(server)
const clients: TabsItem[] = MCP_CLIENT_IDS.map((value) => ({ label: MCP_CLIENTS[value], value }))

const tabsUi = {
  list: "w-auto",
  indicator: "bg-default shadow-xs ring ring-default",
  trigger: "text-sm data-[state=active]:text-highlighted",
  leadingIcon: "hidden size-3.5 sm:inline-flex",
}

const client = ref<McpClient>("claude")
const { everyplaceOrigin } = useRuntimeConfig().public
const SCOPES = { feed: "Messages and answers", notes: "Review notes", full: "Full access" } as const
const { agents, status, disconnect } = useAgents()
const { data: me } = useMe()
const description = computed(() => {
  if (!me.value) return undefined
  const team = me.value.mode === "team"
  if (!me.value.publicLinks)
    return team
      ? "New drops start shared with the team. Public links are off."
      : "New drops start restricted. Public links are off."
  return team
    ? "Anyone with the link can read a new top-level drop. Ask your agent to use Team for internal work."
    : "Anyone with the link can read a new top-level drop. Ask your agent to keep sensitive work restricted."
})
</script>

<template>
  <PageShell id="agents" title="Agents" :description="description">
    <section class="rounded-xl bg-default p-5 ring ring-default">
      <h2 class="font-medium text-highlighted">Connect an agent</h2>
      <div class="mt-4 -mx-1 overflow-x-auto px-1">
        <UiTabs v-model="client" :items="clients" size="sm" :ui="{ ...tabsUi, root: 'w-max' }" />
      </div>
      <AgentsCodeBlock class="mt-3" :code="MCP_SNIPPETS[client]" />
      <p class="mt-3 text-sm text-pretty text-muted">{{ MCP_HINTS[client] }}</p>

      <div class="mt-4 space-y-3 border-t border-default pt-4">
        <div
          v-if="MCP_SNIPPETS[client] !== server"
          class="flex items-center gap-2 rounded-md border border-default bg-muted py-1 pr-1 pl-3"
        >
          <span class="label-mono">Server</span>
          <span class="min-w-0 flex-1 truncate font-mono text-xs text-highlighted">{{ server }}</span>
          <DropCopyButton aria-label="Copy server URL" size="xs" :value="server" />
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
          <span
            >The <NuxtLink to="/skills" class="underline underline-offset-4">skills</NuxtLink> come with the
            server.</span
          >
          <UiTooltip text="A starter HTML plan your agent can fill in and drop">
            <DropCopyButton label="Copy plan template" size="sm" :value="PLAN_TEMPLATE" />
          </UiTooltip>
        </div>
      </div>
    </section>

    <section class="mt-8">
      <h2 class="label-mono mb-2">Connected</h2>
      <ul class="divide-y divide-default rounded-lg border border-default">
        <li v-if="status === 'pending' && !agents.length" class="px-4 py-3">
          <UiSkeleton class="h-9 w-full" />
        </li>
        <li v-else-if="!agents.length" class="px-4 py-8 text-center text-sm text-muted">
          None yet. An agent shows up here once you allow it.
        </li>
        <li v-for="agent in agents" :key="agent.id" class="flex items-center gap-3 px-4 py-3">
          <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-elevated ring-1 ring-default ring-inset">
            <AgentIcon :name="agent.name" kind="agent" class="size-4" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-highlighted">{{ agent.name }}</p>
            <p v-if="agent.everyplace?.signIn" class="flex items-center gap-1.5 truncate text-xs text-error">
              <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full bg-error" />
              Everyplace must sign in again. Messages to your agent fail until it does.
            </p>
            <p v-else-if="agent.everyplace" class="flex items-center gap-1.5 truncate text-xs text-muted">
              <span
                aria-hidden="true"
                class="size-1.5 shrink-0 rounded-full"
                :class="agent.everyplace.listening ? 'bg-success' : 'bg-accented'"
              />
              {{ SCOPES[agent.everyplace.scope] }} ·
              {{ agent.everyplace.listening ? "A computer is listening" : "No computer listening" }}
            </p>
            <p v-else-if="agent.connectedAt" class="truncate text-xs text-muted">
              Connected <RelativeTime :at="agent.connectedAt" />
            </p>
          </div>
          <UiButton
            v-if="agent.everyplace"
            :href="`${everyplaceOrigin}/link`"
            target="_blank"
            rel="noopener"
            label="Manage in Everyplace"
            size="sm"
            variant="outline"
          />
          <UiButton label="Disconnect" size="sm" variant="ghost" @click="disconnect(agent)" />
        </li>
      </ul>
      <details v-if="agents.length" class="mt-3 text-sm text-muted">
        <summary class="cursor-pointer hover:text-highlighted">What to ask first</summary>
        <AgentsCodeBlock class="mt-2" :code="MCP_FIRST_PROMPT" />
        <p class="mt-2">It answers with the link.</p>
      </details>
    </section>
  </PageShell>
</template>
