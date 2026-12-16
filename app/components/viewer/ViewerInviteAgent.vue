<script setup lang="ts">
import { knownAgent } from "#shared/agents"
import { invitePrompt } from "#shared/feedback"

defineProps<{ own: boolean; url: string }>()
const { data: connections } = useAgentList()
const connected = computed(() => connections.value.some((agent) => !agent.extension))
const agents = [
  ["Claude", "-left-2.5 bottom-4"],
  ["Codex", "left-8.5 -bottom-3"],
  ["Cursor", "left-20 -bottom-1.5"],
  ["Gemini", "left-31.5 -bottom-3"],
  ["Copilot", "left-43 -bottom-2 max-[24rem]:hidden"],
].map(([name, at]) => ({ ...knownAgent(name!)!, at }))
</script>

<template>
  <section class="relative -mx-4 -mb-4 overflow-hidden border-t border-default bg-elevated/50 px-4 pt-3 pb-4">
    <h3 class="text-sm font-medium text-highlighted">Invite your agent</h3>
    <p class="text-xs text-muted">Your agent signs in as you and joins this drop.</p>
    <span aria-hidden="true" class="pointer-events-none absolute inset-0">
      <img
        v-for="agent in agents"
        :key="agent.key"
        alt=""
        class="absolute size-9 rounded-full shadow-xs ring-1 ring-default"
        :class="agent.at"
        :src="agent.logo"
      />
    </span>
    <div class="relative mt-3 flex justify-end">
      <DropCopyButton
        class="min-w-27 shrink-0 justify-center pointer-coarse:h-11"
        label="Copy invite"
        size="sm"
        :value="invitePrompt(url, { own, connected })"
        variant="outline"
      />
    </div>
  </section>
</template>
