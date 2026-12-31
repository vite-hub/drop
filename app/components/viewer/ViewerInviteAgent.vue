<script setup lang="ts">
import { knownAgent } from "#shared/agents"
import { invitePrompt } from "#shared/feedback"

defineProps<{ own: boolean; url: string }>()
const { copy, copied } = useCopy()
const { data: connections } = useAgentList()
const connected = computed(() => connections.value.some((agent) => !agent.extension))
const agents = ["Claude", "Codex", "Cursor"].map((name) => knownAgent(name)!)
</script>

<template>
  <section class="flex items-center justify-between gap-4 border-t border-default p-4">
    <div>
      <h3 class="text-sm font-medium text-highlighted">Invite your agent</h3>
      <p class="text-[13px]/4.5 text-muted">It signs in as you.</p>
    </div>
    <UiButton
      aria-live="polite"
      class="w-37 justify-center px-2 pointer-coarse:h-11"
      :icon="copied() ? 'i-mingcute-check-line' : undefined"
      :label="copied() ? 'Copied' : 'Copy prompt'"
      size="sm"
      variant="outline"
      @click="copy(invitePrompt(url, { own, connected }))"
    >
      <template v-if="!copied()" #leading>
        <span aria-hidden="true" class="flex shrink-0 -space-x-1.5">
          <img
            v-for="agent in agents"
            :key="agent.key"
            alt=""
            class="size-4.5 max-w-none shrink-0 rounded-full bg-white ring-[1.5px] ring-(--ui-bg)"
            :src="agent.logo"
          />
        </span>
      </template>
    </UiButton>
  </section>
</template>
