<script setup lang="ts">
const { speaker, small = false } = defineProps<{ speaker: ChatSpeaker; small?: boolean }>()
</script>

<template>
  <span
    v-if="speaker.agent"
    class="inline-grid shrink-0 place-items-center rounded-full bg-elevated dark:bg-white dark:text-black"
    :class="small ? 'size-4' : 'size-6'"
  >
    <AgentIcon :class="small ? 'size-3.5' : 'size-4'" kind="agent" :name="speaker.name" />
  </span>
  <UiAvatar v-else :alt="speaker.name" :size="small ? '3xs' : 'xs'" :src="speaker.image" />
</template>
