<script setup lang="ts">
import type { DropSummary } from "#shared/types"

const { step, team, firstDoc } = defineProps<{ step: string; team: boolean; firstDoc?: DropSummary }>()
const emit = defineEmits<{ upload: []; site: [] }>()

const origin = useRequestURL().origin
const snippets = mcpSnippets(`${origin}/mcp`)
const clients = MCP_CLIENT_IDS.map((value) => ({ label: MCP_CLIENTS[value], value }))
const client = ref<McpClient>("claude")

const tabsUi = {
  list: "w-auto",
  indicator: "bg-default shadow-xs ring ring-default",
  trigger: "text-xs data-[state=active]:text-highlighted",
}
</script>

<template>
  <div class="space-y-3 text-sm text-pretty text-muted">
    <template v-if="step === 'agent'">
      <div class="-mx-1 overflow-x-auto px-1">
        <UiTabs v-model="client" :items="clients" size="xs" :ui="{ ...tabsUi, root: 'w-max' }" />
      </div>
      <AgentsCodeBlock :code="snippets[client]" />
      <p>
        {{ MCP_HINTS[client] }} It shows up under
        <NuxtLink class="text-highlighted underline" to="/agents">Agents</NuxtLink> once you allow it.
      </p>
    </template>

    <template v-else-if="step === 'drop'">
      <p>Ask your agent for something to review. It answers with the link.</p>
      <AgentsCodeBlock :code="MCP_FIRST_PROMPT" />
      <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
        Or add a Markdown, HTML, or image file.
        <UiButton
          icon="i-mingcute-upload-2-line"
          label="Upload a file"
          size="xs"
          variant="outline"
          @click="emit('upload')"
        />
      </p>
    </template>

    <template v-else-if="step === 'share'">
      <p v-if="team">
        Teammates can find your drops in the Team tab. Anyone with a public link can read them. Choose Team in Share to
        close the link, or Restricted to limit access to you, admins and people you invite.
      </p>
      <p v-else>
        Anyone with a public link can read the drop. Choose Restricted in Share to limit access to you, admins and
        people you invite.
      </p>
      <UiButton
        v-if="firstDoc"
        :label="`Open ${firstDoc.title}`"
        size="xs"
        :to="`/drops/${firstDoc.id}`"
        trailing-icon="i-mingcute-arrow-right-line"
        variant="outline"
      />
      <p v-else>Drop something first.</p>
    </template>

    <template v-else>
      <p>
        Comment on a live site, like a preview build, through the browser extension or a script tag. Notes arrive with
        screenshots your agent can read.
      </p>
      <UiButton
        icon="i-mingcute-globe-line"
        label="New site review"
        size="xs"
        variant="outline"
        @click="emit('site')"
      />
    </template>
  </div>
</template>
