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
  sent: "Sent to agent",
  delivered: "Delivered to agent",
  queued: "Queued for agent",
  working: "Agent working",
  replied: "Agent replied",
  failed: "Not delivered",
  gone: "Session gone",
  cancelled: "Message cancelled",
  ended: "Ended without replying",
}
const status = computed(() => (state.kind === "status" ? state.status : null))
const label = computed(() => {
  if (status.value === "starting") return "Starting agent"
  if (!status.value) return "Agent ready"
  return WORDS[status.value]
})
const tip = computed(() => {
  if (status.value === "starting") return "Starting a session on your computer"
  if (!status.value) return "A session answers for this drop"
  return agentStatusLine(status.value, conversation.machine.online, conversation.machine.signIn)
})
const failed = computed(
  () =>
    status.value !== null &&
    status.value !== "starting" &&
    (status.value === "ended" || isFailing(status.value, conversation.machine.signIn)),
)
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
          :sign-in="conversation.machine.signIn"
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
