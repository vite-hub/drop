<script setup lang="ts">
import type { CommentAgent } from "#shared/types"

defineProps<{ agent?: CommentAgent | null }>()
</script>

<template>
  <p
    v-if="agent && (agent.model || agent.via || agent.thread)"
    class="flex flex-wrap items-center gap-x-1.5 text-xs wrap-anywhere text-muted"
  >
    <slot />
    <span v-if="agent.model">{{ agent.model }}</span>
    <span v-if="agent.via">via {{ agent.via }}</span>
    <AgentThreadLink :thread="agent.thread" />
  </p>
</template>
