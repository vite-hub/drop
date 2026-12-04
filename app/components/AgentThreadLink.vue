<script setup lang="ts">
import { threadLinks } from "#shared/agents"

const props = defineProps<{ thread?: string | null }>()
const links = computed(() => threadLinks(props.thread))
const web = computed(() => links.value && /^https?:/.test(links.value.app))
</script>

<template>
  <span v-if="links" class="inline-flex items-center gap-1.5">
    <a
      class="inline-flex items-center gap-0.5 hover:text-highlighted hover:underline"
      :href="links.app"
      :rel="web ? 'noopener noreferrer' : undefined"
      :target="web ? '_blank' : undefined"
      title="Open the session this agent wrote from"
      ><UIcon class="size-3" name="i-mingcute-chat-3-line" />Thread</a
    >
    <a
      v-if="links.web"
      class="hover:text-highlighted hover:underline"
      :href="links.web"
      rel="noopener noreferrer"
      target="_blank"
      title="Open the session in T3 Code on the web"
      >Web</a
    >
  </span>
</template>
