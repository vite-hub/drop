<script setup lang="ts">
import { threadLink } from "#shared/agents"

const props = defineProps<{ thread?: string | null }>()
const href = computed(() => threadLink(props.thread))
const web = computed(() => href.value && /^https?:/.test(href.value))
</script>

<template>
  <a
    v-if="href"
    class="hover:text-highlighted hover:underline"
    :href="href"
    :rel="web ? 'noopener noreferrer' : undefined"
    :target="web ? '_blank' : undefined"
    title="Open the session this agent wrote from"
    >{{ thread?.startsWith("t3-thread://") ? "Open in T3 Code" : "Open session" }}</a
  >
</template>
