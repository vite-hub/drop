<script setup lang="ts">
const { speaker } = defineProps<{ speaker: ChatSpeaker }>()
</script>

<template>
  <span
    v-if="speaker.agent"
    class="inline-grid size-6 shrink-0 place-items-center rounded-full bg-elevated text-[length:15px] dark:bg-white dark:text-black"
  >
    <AgentIcon class="size-[1em]" kind="agent" :name="speaker.name" />
  </span>
  <UiAvatar v-else :alt="speaker.name" class="size-6 text-[9px]" :src="speaker.image" />
</template>
