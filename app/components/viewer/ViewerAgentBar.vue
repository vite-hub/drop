<script setup lang="ts">
import type { AgentConversation } from "#shared/agent-thread"
import type { PromptSlot } from "~/utils/agent-status"

const { state, conversation } = defineProps<{
  state: PromptSlot
  conversation: AgentConversation
  submit: (project: string, requestId: string) => Promise<void>
}>()
const emit = defineEmits<{ open: [] }>()
const startOpen = ref(false)

const WORDS = {
  sent: "sent",
  delivered: "delivered",
  queued: "queued",
  working: "working",
  replied: "replied",
  failed: "couldn’t deliver",
  gone: "session gone",
  cancelled: "cancelled",
  ended: "ended without replying",
}
const status = computed(() => (state.kind === "status" ? state.status : null))
const label = computed(() => {
  if (status.value === "starting") return "Starting agent"
  if (!status.value) return "Agent ready"
  return `Agent notified · ${WORDS[status.value]}`
})
const tip = computed(() => {
  if (status.value === "starting") return "Your computer is starting a session for this drop"
  if (!status.value) return "A session answers for this drop. Open the agent"
  return agentStatusLine(status.value, conversation.machine.online)
})
const failed = computed(() => status.value === "failed" || status.value === "gone" || status.value === "ended")
</script>

<template>
  <UiPopover v-if="state.kind === 'start'" v-model:open="startOpen" :content="{ side: 'top', align: 'end' }">
    <UiButton
      class="shrink-0"
      color="neutral"
      data-usage="agent"
      icon="i-mingcute-play-line"
      label="Start agent"
      size="xs"
      variant="ghost"
    />
    <template #content>
      <div class="w-72 [&>section]:border-t-0">
        <ViewerAgentStart
          :can-start="conversation.machine.canStart"
          :online="conversation.machine.online"
          :since="conversation.responsible?.at ?? 0"
          :start="conversation.start"
          :started="false"
          :submit="submit"
        />
      </div>
    </template>
  </UiPopover>
  <UiTooltip v-else :content="{ side: 'top', sideOffset: 8 }" :text="tip">
    <UiButton
      :class="failed ? 'max-w-56 shrink-0 text-error' : 'max-w-56 shrink-0'"
      color="neutral"
      data-usage="agent"
      icon="i-mingcute-ai-line"
      :label="label"
      size="xs"
      variant="ghost"
      @click="emit('open')"
    />
  </UiTooltip>
  <span class="sr-only" role="status">{{ state.kind === "status" ? label : "" }}</span>
</template>
