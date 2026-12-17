<script setup lang="ts">
import { sessionLink } from "#shared/agents"

const props = defineProps<{ thread?: string | null }>()
const { everyplaceOrigin } = useRuntimeConfig().public
const href = computed(() => (props.thread ? sessionLink(everyplaceOrigin, props.thread) : null))
</script>

<template>
  <a
    v-if="href"
    class="hover:text-highlighted hover:underline"
    :href="href"
    rel="noopener noreferrer"
    target="_blank"
    title="Open the session this agent wrote from"
    >Open session</a
  >
</template>
