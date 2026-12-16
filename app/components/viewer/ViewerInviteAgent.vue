<script setup lang="ts">
import { knownAgent } from "#shared/agents"
import { invitePrompt } from "#shared/feedback"

defineProps<{ own: boolean; url: string }>()
const { copy, copied } = useCopy()
const { data: connections } = useAgentList()
const connected = computed(() => connections.value.some((agent) => !agent.extension))
const agents = ["Claude", "Codex", "Cursor", "Gemini", "Copilot"].map((name) => knownAgent(name)!)
</script>

<template>
  <section class="-mb-4">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-sm font-medium text-highlighted">Invite your agent</h3>
      <UiButton
        aria-live="polite"
        class="min-w-25 shrink-0 justify-center pointer-coarse:h-11"
        :label="copied() ? 'Copied' : 'Copy invite'"
        size="sm"
        variant="outline"
        @click="copy(invitePrompt(url, { own, connected }))"
      />
    </div>
    <div aria-hidden="true" class="mt-3 flex h-8 justify-between overflow-hidden px-px pt-px">
      <img
        v-for="agent in agents"
        :key="agent.key"
        alt=""
        class="size-9 rounded-full ring-1 ring-default odd:mt-2"
        :src="agent.logo"
      />
    </div>
  </section>
</template>
