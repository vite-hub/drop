<script setup lang="ts">
import { TicketView } from "vite-hub/ui"
import type { PullTicket } from "#shared/types"

const props = defineProps<{ ticket: PullTicket; pullUrl: string }>()
const emit = defineEmits<{ pull: [] }>()
function open({ pullRequest, event }: { pullRequest: { url?: string }; event: MouseEvent }) {
  if (pullRequest.url !== props.pullUrl) return
  event.preventDefault()
  emit("pull")
}
</script>

<template>
  <TicketView :ticket="ticket" @open="open">
    <template v-if="ticket.description" #description>
      <p class="whitespace-pre-wrap">{{ ticket.description }}</p>
    </template>
  </TicketView>
</template>
