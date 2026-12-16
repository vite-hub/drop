<script setup lang="ts">
import { knownAgent } from "#shared/agents"
import { invitePrompt } from "#shared/feedback"

defineProps<{ title: string; url: string }>()
const agents = ["Claude", "Codex", "Cursor", "Gemini", "Copilot"].map((name) => knownAgent(name)!)
</script>

<template>
  <section class="flex flex-col gap-2.5 rounded-lg bg-elevated p-3">
    <div>
      <h3 class="text-sm font-medium text-highlighted">Invite your agent</h3>
      <p class="text-xs text-pretty text-muted">
        Paste the prompt into Claude, Codex or ChatGPT. It signs in as you and joins this drop.
      </p>
    </div>
    <div class="flex items-center justify-between gap-2">
      <span aria-hidden="true" class="flex items-center gap-1">
        <img v-for="agent in agents" :key="agent.key" alt="" class="size-5 rounded-full" :src="agent.logo" />
      </span>
      <DropCopyButton
        class="min-w-27 shrink-0 justify-center pointer-coarse:h-11"
        label="Copy prompt"
        size="sm"
        :value="invitePrompt(title, url)"
        variant="outline"
      />
    </div>
  </section>
</template>
