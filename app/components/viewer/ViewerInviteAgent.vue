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
  <section class="flex items-center justify-between gap-2">
    <h3 class="text-sm font-medium text-highlighted">Invite your agent</h3>
    <UiButton
      aria-live="polite"
      class="group min-w-45 shrink-0 justify-center pointer-coarse:h-11"
      :label="copied() ? 'Copied' : 'Copy prompt'"
      size="sm"
      variant="outline"
      @click="copy(invitePrompt(url, { own, connected }))"
    >
      <template #leading>
        <span aria-hidden="true" class="flex -space-x-1.5">
          <img
            v-for="agent in agents"
            :key="agent.key"
            alt=""
            class="size-4.5 rounded-full ring-[1.5px] ring-(--ui-bg) group-hover:ring-(--ui-bg-muted) dark:ring-(--ui-bg-elevated)"
            :src="agent.logo"
          />
        </span>
      </template>
    </UiButton>
  </section>
</template>
